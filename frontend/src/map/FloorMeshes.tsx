import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { DeviceFixture, GeneratedFloor, Severity } from '@/types';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { activeFilterCount, deviceMatchesFilters } from '@/lib/filters';
import { elevationScale, useSceneMotion } from './SceneMotionContext';
import { useMapPalette, tonePlanFill, type MapPalette } from './mapPalette';
import {
  floorShapeGeometry,
  pointsFromNormalized,
  polygonLoop,
  slabGeometry
} from './floorShapes';

interface FloorVisualProps {
  floor: GeneratedFloor;
  show: boolean;
}

function severityColor(device: DeviceFixture, palette: MapPalette): string {
  if (device.connectivity === 'offline') return palette.markerOffline;
  switch (device.severity) {
    case 1: return palette.severity[1];
    case 2: return palette.severity[2];
    case 3: return palette.severity[3];
    case 4: return palette.severity[4];
    default: return palette.marker;
  }
}

function SeverityMarker({
  severity,
  color,
  selected,
  visible
}: {
  severity: Severity | null | undefined;
  color: string;
  selected: boolean;
  visible: boolean;
}) {
  const scale = selected ? 1.28 : 1;
  const material = <meshBasicMaterial color={color} transparent opacity={visible ? 1 : 0.16} />;
  if (severity === 1) {
    return (
      <mesh position={[0, 0.88, 0]} scale={scale}>
        <octahedronGeometry args={[0.19, 0]} />
        {material}
      </mesh>
    );
  }
  if (severity === 2) {
    return (
      <mesh position={[0, 0.9, 0]} scale={scale}>
        <coneGeometry args={[0.19, 0.32, 3]} />
        {material}
      </mesh>
    );
  }
  if (severity === 3) {
    return (
      <mesh position={[0, 0.88, 0]} scale={scale}>
        <boxGeometry args={[0.25, 0.25, 0.25]} />
        {material}
      </mesh>
    );
  }
  if (severity === 4) {
    return (
      <mesh position={[0, 0.88, 0]} scale={scale}>
        <sphereGeometry args={[0.14, 16, 16]} />
        {material}
      </mesh>
    );
  }
  return (
    <mesh position={[0, 0.88, 0]} scale={scale}>
      <sphereGeometry args={[0.14, 16, 16]} />
      {material}
    </mesh>
  );
}

function SpaceMesh({ floor, space, index }: { floor: GeneratedFloor; space: GeneratedFloor['spaces'][number]; index: number }) {
  const selectedId = useTwinStore((state) => state.selectedId);
  const hoveredId = useTwinStore((state) => state.hoveredId);
  const theme = useTwinStore((state) => state.theme);
  const focusEntity = useTwinStore((state) => state.focusEntity);
  const hoverEntity = useTwinStore((state) => state.hoverEntity);
  const palette = useMapPalette();
  const geometry = useMemo(() => floorShapeGeometry(space.polygon, floor), [floor, space]);
  const sourceColor = floor.display.spaceFills[space.id] ?? (space.kind === 'hall' ? palette.hallFallback : palette.spaceFallback);
  const color = tonePlanFill(sourceColor, theme);
  const selected = selectedId === space.id;
  const hovered = hoveredId === space.id;

  return (
    <group>
      <mesh
        geometry={geometry}
        position={[0, 0.006 + index * 0.0003, 0]}
        receiveShadow
        onClick={(event) => {
          event.stopPropagation();
          focusEntity(space.id, { source: 'map', floorId: floor.id, floorView: 'single' });
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          hoverEntity(space.id);
        }}
        onPointerOut={() => {
          if (hoveredId === space.id) hoverEntity(null);
        }}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.95}
          metalness={0}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      {(selected || hovered) && (
        <lineLoop geometry={polygonLoop(space.polygon, floor, 0.04)}>
          <lineBasicMaterial color={selected ? palette.selected : palette.hover} transparent opacity={selected ? 0.95 : 0.6} />
        </lineLoop>
      )}
    </group>
  );
}

function WallGroup({ floor }: { floor: GeneratedFloor }) {
  const motion = useSceneMotion();
  const group = useRef<THREE.Group>(null);
  const palette = useMapPalette();
  const topMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: palette.wallTop, roughness: 0.92 }), [palette]);
  const sideMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: palette.wallSide, roughness: 0.94 }), [palette]);
  const materials = useMemo(
    () => [sideMaterial, sideMaterial, topMaterial, sideMaterial, sideMaterial, sideMaterial],
    [sideMaterial, topMaterial]
  );
  const edgeMaterial = useMemo(() => new THREE.LineBasicMaterial({ color: palette.wallEdge, transparent: true, opacity: 0.72 }), [palette]);
  const walls = useMemo(() => floor.walls.map((wall) => {
    const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const [a, b] = wall.points;
    const start = new THREE.Vector3((a.u - 0.5) * widthMeters, 0, (a.v - 0.5) * depthMeters);
    const end = new THREE.Vector3((b.u - 0.5) * widthMeters, 0, (b.v - 0.5) * depthMeters);
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    const height = wall.heightMeters;
    const geometry = new THREE.BoxGeometry(length, height, wall.thicknessMeters);
    const position = [(start.x + end.x) / 2, height / 2, (start.z + end.z) / 2] as [number, number, number];
    const rotation = -Math.atan2(dz, dx);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial);
    return { wall, geometry, position, rotation, edges, length };
  }), [floor, edgeMaterial, palette]);

  useFrame(() => {
    if (group.current) group.current.scale.y = elevationScale(motion.current.elevationT);
  });

  return (
    <group ref={group} name="walls">
      {walls.map(({ wall, geometry, position, rotation, edges, length }) => (
        length < 0.02 ? null : (
          <group key={wall.id}>
            <mesh
              geometry={geometry}
              material={materials}
              position={position}
              rotation-y={rotation}
              castShadow
              receiveShadow
              raycast={() => null}
            />
            <primitive object={edges} position={position} rotation-y={rotation} />
          </group>
        )
      ))}
    </group>
  );
}

function ShaftGroup({ floor }: { floor: GeneratedFloor }) {
  const motion = useSceneMotion();
  const group = useRef<THREE.Group>(null);
  const palette = useMapPalette();
  const material = useMemo(() => new THREE.MeshStandardMaterial({
    color: palette.shaft, roughness: 0.34, metalness: 0.05, transparent: true, opacity: 0.38, depthWrite: false
  }), [palette]);
  const carMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: palette.elevatorCar, roughness: 0.38, metalness: 0.18, transparent: true, opacity: 0.82
  }), [palette]);
  const edgeMaterial = useMemo(() => new THREE.LineBasicMaterial({ color: palette.shaftEdge, transparent: true, opacity: 0.8 }), [palette]);
  const boxes = useMemo(() => floor.shafts.map((shaft) => {
    const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const us = shaft.polygon.map((point) => point.u);
    const vs = shaft.polygon.map((point) => point.v);
    const center = [
      ((Math.min(...us) + Math.max(...us)) / 2 - 0.5) * widthMeters,
      Math.max(0, (floor.coordinateSystem.metric.shaftHeightMeters ?? 3.2) / 2),
      ((Math.min(...vs) + Math.max(...vs)) / 2 - 0.5) * depthMeters
    ] as [number, number, number];
    const width = (Math.max(...us) - Math.min(...us)) * widthMeters;
    const depth = (Math.max(...vs) - Math.min(...vs)) * depthMeters;
    const height = floor.coordinateSystem.metric.shaftHeightMeters ?? 3.2;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial);
    const elevator = floor.elevators.find((item) => item.shaftId === shaft.id);
    if (!elevator) return { shaft, geometry, edges, center, height, car: null };
    const carHeight = Math.min(2.5, Math.max(1.1, height - 0.5));
    const carGeometry = new THREE.BoxGeometry(width * 0.6, carHeight, depth * 0.6);
    const carCenter = [center[0], 0.12 + carHeight / 2, center[2]] as [number, number, number];
    const carEdges = new THREE.LineSegments(new THREE.EdgesGeometry(carGeometry), edgeMaterial);
    return { shaft, geometry, edges, center, height, car: { elevator, carGeometry, carEdges, carCenter } };
  }), [floor, edgeMaterial, palette]);

  useFrame(() => {
    if (group.current) group.current.scale.y = elevationScale(motion.current.elevationT);
  });

  return (
    <group ref={group} name="shafts">
      {boxes.map(({ shaft, geometry, edges, center, car }) => (
        <group key={shaft.id}>
          <mesh
            geometry={geometry}
            material={material}
            position={center}
            castShadow
            raycast={() => null}
          />
          <primitive object={edges} position={center} />
          {car && (
            <group name={`${shaft.id}-car`} userData={{ elevatorId: car.elevator.id }}>
              <mesh
                geometry={car.carGeometry}
                material={carMaterial}
                position={car.carCenter}
                castShadow
                raycast={() => null}
              />
              <primitive object={car.carEdges} position={car.carCenter} />
            </group>
          )}
        </group>
      ))}
    </group>
  );
}

function StairGroup({ floor }: { floor: GeneratedFloor }) {
  const motion = useSceneMotion();
  const group = useRef<THREE.Group>(null);
  const palette = useMapPalette();
  const material = useMemo(() => new THREE.MeshStandardMaterial({
    color: palette.stair, roughness: 0.86, metalness: 0
  }), [palette]);
  const edgeMaterial = useMemo(() => new THREE.LineBasicMaterial({
    color: palette.stairEdge, transparent: true, opacity: 0.58
  }), [palette]);

  const stairs = useMemo(() => floor.staircases.map((stair) => {
    const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const us = stair.polygon.map((point) => point.u);
    const vs = stair.polygon.map((point) => point.v);
    const minU = Math.min(...us);
    const maxU = Math.max(...us);
    const minV = Math.min(...vs);
    const maxV = Math.max(...vs);
    const width = (maxU - minU) * widthMeters;
    const depth = (maxV - minV) * depthMeters;
    const stepCount = 8;
    const totalHeight = Math.min(1.6, Math.max(0.9, (floor.coordinateSystem.metric.floorToFloorMeters ?? 3.2) * 0.5));
    const alongU = width >= depth;
    const stepRun = (alongU ? width : depth) / stepCount;
    const steps = [];
    for (let index = 0; index < stepCount; index += 1) {
      const height = totalHeight * ((index + 1) / stepCount);
      const geometry = new THREE.BoxGeometry(alongU ? stepRun : width, height, alongU ? depth : stepRun);
      const center = [
        ((minU + maxU) / 2 - 0.5) * widthMeters + (alongU ? (index + 0.5) * stepRun - (width / 2) : 0),
        height / 2,
        ((minV + maxV) / 2 - 0.5) * depthMeters + (!alongU ? (index + 0.5) * stepRun - (depth / 2) : 0)
      ] as [number, number, number];
      steps.push({ geometry, center, edges: new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial) });
    }
    return { stair, steps };
  }), [edgeMaterial, floor]);

  useFrame(() => {
    if (group.current) group.current.scale.y = elevationScale(motion.current.elevationT);
  });

  return (
    <group ref={group} name="staircases">
      {stairs.map(({ stair, steps }) => (
        <group key={stair.id} name={stair.id}>
          {steps.map(({ geometry, center, edges }, index) => (
            <group key={index}>
              <mesh geometry={geometry} material={material} position={center} castShadow receiveShadow raycast={() => null} />
              <primitive object={edges} position={center} />
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

function DoorGroup({ floor }: { floor: GeneratedFloor }) {
  const motion = useSceneMotion();
  const group = useRef<THREE.Group>(null);
  const palette = useMapPalette();
  const material = useMemo(() => new THREE.MeshStandardMaterial({
    color: palette.door, roughness: 0.38, metalness: 0.25, transparent: true, opacity: 0.72
  }), [palette]);
  const doors = useMemo(() => floor.doors.map((door) => {
    const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const height = floor.coordinateSystem.metric.doorHeightMeters;
    const width = door.widthMeters ?? 1.0;
    const x = (door.center.u - 0.5) * widthMeters;
    const z = (door.center.v - 0.5) * depthMeters;
    const geometry = new THREE.BoxGeometry(width, height, 0.08);
    return { door, geometry, position: [x, height / 2, z] as [number, number, number] };
  }), [floor, palette]);

  useFrame(() => {
    if (group.current) group.current.scale.y = elevationScale(motion.current.elevationT);
  });

  return (
    <group ref={group} name="doors">
      {doors.map(({ door, geometry, position }) => (
        <mesh
          key={door.id}
          geometry={geometry}
          material={material}
          position={position}
          castShadow
          raycast={() => null}
        />
      ))}
    </group>
  );
}

function PropGroup({ floor }: { floor: GeneratedFloor }) {
  const theme = useTwinStore((state) => state.theme);
  const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  return (
    <group name="props">
      {floor.display.props.map((prop) => {
        const x = (prop.center.u - 0.5) * widthMeters;
        const z = (prop.center.v - 0.5) * depthMeters;
        const width = prop.size[0] * widthMeters;
        const depth = prop.size[1] * depthMeters;
        return (
          <mesh
            key={prop.id}
            position={[x, prop.heightMeters / 2 + 0.012, z]}
            castShadow
            receiveShadow
            raycast={() => null}
          >
            <boxGeometry args={[width, prop.heightMeters, depth]} />
            <meshStandardMaterial color={tonePlanFill(prop.fill, theme)} roughness={0.82} metalness={0} />
          </mesh>
        );
      })}
    </group>
  );
}

function DeviceMarkers({ floor }: { floor: GeneratedFloor }) {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const focusedId = useTwinStore((state) => state.focusedId);
  const hoveredId = useTwinStore((state) => state.hoveredId);
  const layers = useTwinStore((state) => state.layers);
  const filters = useTwinStore((state) => state.filters);
  const focusEntity = useTwinStore((state) => state.focusEntity);
  const hoverEntity = useTwinStore((state) => state.hoverEntity);
  const palette = useMapPalette();

  const devices = useMemo(() => {
    return data.devices
      .filter((device) => String(device.floor) === floor.id)
      .map((device) => {
        const point = data.devicePlacementById.get(device.id);
        return point ? { device, point } : null;
      })
      .filter((item): item is { device: DeviceFixture; point: { u: number; v: number } } => Boolean(item));
  }, [data, floor.id]);

  const widthMeters = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depthMeters = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  const filtersActive = activeFilterCount(filters) > 0;

  return (
    <>
      {devices.map(({ device, point }) => {
        const x = (point.u - 0.5) * widthMeters;
        const z = (point.v - 0.5) * depthMeters;
        const color = layers.alarms
          ? severityColor(device, palette)
          : device.connectivity === 'offline' ? palette.markerOffline : palette.marker;
        const selected = selectedId === device.id || focusedId === device.id;
        const hovered = hoveredId === device.id;
        const focused = selected;
        const visibleByFilter = !filtersActive
          || deviceMatchesFilters(device, filters, data.events)
          || selected
          || hovered;
        return (
          <group key={device.id} position={[x, 0, z]} visible={layers.devices}>
            {/* A generous invisible hit target keeps the small device pins
                comfortably clickable without changing their rendered size. */}
            <mesh
              position={[0, 0.12, 0]}
              rotation-x={-Math.PI / 2}
              onClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onPointerOver={(event) => {
                event.stopPropagation();
                hoverEntity(device.id);
                if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
              }}
              onPointerOut={(event) => {
                event.stopPropagation();
                if (hoveredId === device.id) hoverEntity(null);
                if (typeof document !== 'undefined') document.body.style.cursor = '';
              }}
            >
              <circleGeometry args={[0.95, 24]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} side={THREE.DoubleSide} />
            </mesh>
            <mesh
              position={[0, 0.05, 0]}
              rotation-x={-Math.PI / 2}
              onClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onPointerOver={(event) => {
                event.stopPropagation();
                hoverEntity(device.id);
                if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
              }}
              onPointerOut={(event) => {
                event.stopPropagation();
                if (hoveredId === device.id) hoverEntity(null);
                if (typeof document !== 'undefined') document.body.style.cursor = '';
              }}
            >
              <ringGeometry args={[selected || hovered ? 0.5 : 0.38, selected || hovered ? 0.66 : 0.5, 36]} />
              <meshBasicMaterial color={color} transparent opacity={visibleByFilter ? (device.connectivity === 'offline' && !layers.alarms ? 0.55 : 0.94) : 0.14} side={THREE.DoubleSide} />
            </mesh>
            <mesh
              position={[0, 0.42, 0]}
              onClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                focusEntity(device.id, { source: 'map', floorId: floor.id, floorView: 'single' });
              }}
              onPointerOver={(event) => {
                event.stopPropagation();
                hoverEntity(device.id);
                if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
              }}
              onPointerOut={(event) => {
                event.stopPropagation();
                if (hoveredId === device.id) hoverEntity(null);
                if (typeof document !== 'undefined') document.body.style.cursor = '';
              }}
            >
              <cylinderGeometry args={[0.018, 0.018, 0.8, 8]} />
              <meshBasicMaterial color={color} transparent opacity={visibleByFilter ? (device.connectivity === 'offline' ? 0.55 : 0.9) : 0.12} />
            </mesh>
            <SeverityMarker severity={device.severity} color={color} selected={selected || hovered} visible={visibleByFilter} />
            {device.severity === 1 && layers.alarms && (
              <mesh position={[0, 0.06, 0]} rotation-x={-Math.PI / 2}>
                <ringGeometry args={[0.62, 0.7, 36]} />
                <meshBasicMaterial
                  color={color}
                  transparent
                  opacity={visibleByFilter ? 0.42 : 0.08}
                  side={THREE.DoubleSide}
                />
              </mesh>
            )}
            {focused && (
              <mesh position={[0, 0.1, 0]} rotation-x={-Math.PI / 2}>
                <ringGeometry args={[0.72, 0.82, 40]} />
                <meshBasicMaterial color={palette.focusRing} transparent opacity={0.75} side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}

export function FloorVisual({ floor, show }: FloorVisualProps) {
  const layers = useTwinStore((state) => state.layers);
  const palette = useMapPalette();
  const slab = useMemo(() => slabGeometry(floor), [floor]);
  const footprint = useMemo(() => {
    const points = floor.footprint?.polygon ?? [];
    if (points.length < 2) return null;
    const world = pointsFromNormalized(points, floor, 0.025);
    world.push(world[0].clone());
    return new THREE.BufferGeometry().setFromPoints(world);
  }, [floor]);
  const slabMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: palette.slab, roughness: 0.96 }), [palette]);
  const floorHeight = floor.coordinateSystem.metric.floorElevationMeters;

  return (
    <group name={`floor-${floor.id}`} position={[0, floorHeight, 0]} visible={show}>
      <mesh geometry={slab} material={slabMaterial} position={[0, -0.18, 0]} receiveShadow castShadow raycast={() => null} />
      {footprint && (
        <lineLoop geometry={footprint}>
          <lineBasicMaterial color={palette.slabEdge} transparent opacity={0.55} />
        </lineLoop>
      )}
      {layers.spaces && (
        <group name="spaces">
          {floor.spaces.map((space, index) => (
            <SpaceMesh key={space.id} floor={floor} space={space} index={index} />
          ))}
          <PropGroup floor={floor} />
        </group>
      )}
      {layers.structure && <WallGroup floor={floor} />}
      {layers.structure && <StairGroup floor={floor} />}
      {layers.elevators && <ShaftGroup floor={floor} />}
      {layers.doors && <DoorGroup floor={floor} />}
      <DeviceMarkers floor={floor} />
    </group>
  );
}
