import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useSelectedAlarmDevice } from '@/lib/useSelectedAlarmDevice';
import { buildRescueRoute } from '@/lib/rescueRoute';
import { floorWorldPoint } from '@/lib/twinGeometry';
import { useMapPalette } from './mapPalette';

export function RescueRoute() {
  const data = useTwinData();
  const palette = useMapPalette();
  const activeDevice = useSelectedAlarmDevice();
  const floorView = useTwinStore((state) => state.floorView);
  const floorId = useTwinStore((state) => state.floorId);
  const alarmsVisible = useTwinStore((state) => state.layers.alarms);
  const routeData = useMemo(() => {
    if (!activeDevice || !activeDevice.severity || !alarmsVisible || floorView !== 'single') return null;
    if (String(activeDevice.floor) !== floorId) return null;
    const floor = data.floorById.get(floorId);
    const placement = data.devicePlacementById.get(activeDevice.id);
    if (!floor || !placement) return null;
    const route = buildRescueRoute(floor, activeDevice, placement);
    if (!route) return null;
    const elevation = floor.coordinateSystem.metric.floorElevationMeters + 0.12;
    const points = [route.start, route.waypoint, route.end].map((point) => {
      const [x, z] = floorWorldPoint(floor, point.u, point.v);
      return new THREE.Vector3(x, elevation, z);
    });
    return { points, color: palette.severity[activeDevice.severity] };
  }, [activeDevice, alarmsVisible, data.devicePlacementById, data.floorById, floorId, floorView, palette]);

  if (!routeData) return null;
  const { points, color } = routeData;
  return (
    <group name="rescue-route">
      <Line
        points={points}
        color={color}
        lineWidth={2.4}
        dashed
        dashSize={0.42}
        gapSize={0.24}
        transparent
        opacity={0.94}
        raycast={() => null}
      />
      {[points[0], points[points.length - 1]].map((point, index) => (
        <mesh key={index} position={[point.x, point.y + 0.01, point.z]} rotation-x={-Math.PI / 2} raycast={() => null}>
          <ringGeometry args={[index === points.length - 1 ? 0.26 : 0.2, index === points.length - 1 ? 0.38 : 0.3, 32]} />
          <meshBasicMaterial color={color} transparent opacity={0.84} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}
