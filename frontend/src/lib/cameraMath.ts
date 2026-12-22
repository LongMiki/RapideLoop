import * as THREE from 'three';
import type { ViewMode } from '@contracts';
import type { GeneratedFloor, ResolvedEntity } from '@/types';
import {
  boundsCenter,
  boundsCorners,
  floorWorldPoint,
  footprintBounds,
  focusBounds,
  unionBounds,
  worldFromPoint,
  type WorldBounds
} from './twinGeometry';

// Plan view is a long-lens top-down view (narrow FOV) so it reads as an
// almost-orthographic architectural plan while staying in the same perspective
// camera used by the 3D mode.
export const PLAN_FOV = 12;
export const THREE_FOV = 38;
export const PLAN_ELEVATION = 0.015;

/**
 * The map viewport has a left context panel and a right floor rail. The director
 * fits/focuses in the remaining "safe" rectangle so a focused point is never
 * covered by those overlays. The right inspector, topbar and bottom lens are
 * separate layout cells and therefore already outside the canvas.
 */
export const SAFE_INSETS = { left: 336, right: 76, top: 18, bottom: 88 };

export interface SafeArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
  safeWidth: number;
  safeHeight: number;
  centerX: number;
  centerY: number;
  ndcX: number;
  ndcY: number;
  fracX: number;
  fracY: number;
}

export interface CameraPose {
  mode: ViewMode;
  position: [number, number, number];
  target: [number, number, number];
  quaternion: [number, number, number, number];
  fov: number;
  elevationT: number;
  focusPoint?: [number, number, number];
}

export interface CameraSubject {
  bounds: WorldBounds;
  focusPoint?: [number, number, number];
  kind: 'floor' | 'all' | 'focus';
}

interface PoseRequest {
  mode: ViewMode;
  floorId: string;
  floorView: 'single' | 'all';
  floors: GeneratedFloor[];
  focusEntity?: ResolvedEntity | null;
  width: number;
  height: number;
}

const CAMERA_DIRECTION = new THREE.Vector3(0.56, 0.62, 0.55).normalize();

export function getSafeArea(width: number, height: number): SafeArea {
  const left = Math.min(SAFE_INSETS.left, Math.max(150, width * 0.34));
  const right = Math.min(SAFE_INSETS.right, Math.max(32, width * 0.085));
  const top = SAFE_INSETS.top;
  const bottom = Math.min(SAFE_INSETS.bottom, Math.max(44, height * 0.18));
  const safeWidth = Math.max(160, width - left - right);
  const safeHeight = Math.max(160, height - top - bottom);
  const centerX = left + safeWidth / 2;
  const centerY = top + safeHeight / 2;
  return {
    left,
    right,
    top,
    bottom,
    safeWidth,
    safeHeight,
    centerX,
    centerY,
    ndcX: (centerX / width) * 2 - 1,
    ndcY: 1 - (centerY / height) * 2,
    fracX: safeWidth / width,
    fracY: safeHeight / height
  };
}

function resolveSubject(request: PoseRequest): CameraSubject | null {
  const { mode, floorId, floorView, floors, focusEntity } = request;
  const floorById = new Map(floors.map((floor) => [floor.id, floor]));
  const shown = mode === 'plan'
    ? [floorById.get(floorId)].filter((floor): floor is GeneratedFloor => Boolean(floor))
    : floorView === 'all'
      ? floors
      : [floorById.get(floorId)].filter((floor): floor is GeneratedFloor => Boolean(floor));

  if (!shown.length) return null;

  if (floorView === 'single' && focusEntity) {
    const focusFloor = floorById.get(focusEntity.floorId);
    if (focusFloor && shown.some((floor) => floor.id === focusFloor.id)) {
      const focusedBounds = focusBounds(focusEntity, focusFloor);
      if (focusedBounds) {
        let focusPoint: [number, number, number] | undefined;
        if (focusEntity.kind === 'device' && focusEntity.point) {
          focusPoint = worldFromPoint(focusFloor, focusEntity.point, 0.34);
        } else if (focusEntity.kind === 'space' && focusEntity.point) {
          const elevation = focusFloor.coordinateSystem.metric.floorElevationMeters;
          const [x, z] = floorWorldPoint(focusFloor, focusEntity.point.u, focusEntity.point.v);
          focusPoint = [x, elevation, z];
        }
        return { bounds: focusedBounds, focusPoint, kind: 'focus' };
      }
    }
  }

  const bounds = unionBounds(shown.map((floor) => footprintBounds(floor)));
  if (!bounds) return null;
  return {
    bounds,
    kind: floorView === 'all' && mode !== 'plan' ? 'all' : 'floor'
  };
}

function quaternionFromLookAt(
  position: [number, number, number],
  target: [number, number, number],
  up: [number, number, number]
): [number, number, number, number] {
  const matrix = new THREE.Matrix4().lookAt(
    new THREE.Vector3(...position),
    new THREE.Vector3(...target),
    new THREE.Vector3(...up)
  );
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(matrix);
  return [quaternion.x, quaternion.y, quaternion.z, quaternion.w];
}

function planPose(subject: CameraSubject, safe: SafeArea, width: number, height: number): CameraPose {
  const aspect = width / height;
  const margin = 1.16;
  const subjectWidth = subject.bounds.maxX - subject.bounds.minX;
  const subjectDepth = subject.bounds.maxZ - subject.bounds.minZ;
  const tan = Math.tan(THREE.MathUtils.degToRad(PLAN_FOV / 2));
  const requiredHeight = Math.max(
    (subjectDepth * height / safe.safeHeight) * margin,
    (subjectWidth * width / safe.safeWidth) * margin / aspect
  ) / (2 * tan);
  const framing = subject.kind === 'focus' ? 1.06 : subject.kind === 'all' ? 0.9 : 0.92;
  const planHeight = THREE.MathUtils.clamp(requiredHeight * framing, 8, 300);
  const halfHeight = planHeight * tan;
  const halfWidth = halfHeight * aspect;
  const center = boundsCenter(subject.bounds);
  const target: [number, number, number] = [
    center[0] - safe.ndcX * halfWidth,
    subject.bounds.minY,
    center[2] + safe.ndcY * halfHeight
  ];
  const position: [number, number, number] = [target[0], target[1] + planHeight, target[2]];
  return {
    mode: 'plan',
    position,
    target,
    quaternion: quaternionFromLookAt(position, target, [0, 0, -1]),
    fov: PLAN_FOV,
    elevationT: PLAN_ELEVATION,
    focusPoint: subject.focusPoint
  };
}

function threePose(subject: CameraSubject, safe: SafeArea, width: number, height: number): CameraPose {
  const aspect = width / height;
  const center = new THREE.Vector3(...boundsCenter(subject.bounds));
  const corners = boundsCorners(subject.bounds).map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const limitX = Math.max(0.1, safe.fracX / 1.16);
  const limitY = Math.max(0.1, safe.fracY / 1.16);
  const probe = new THREE.PerspectiveCamera(THREE_FOV, aspect, 0.1, 600);
  probe.up.set(0, 1, 0);
  let low = 1.5;
  let high = 180;

  for (let index = 0; index < 22; index += 1) {
    const distance = (low + high) / 2;
    probe.position.copy(center).addScaledVector(CAMERA_DIRECTION, distance);
    probe.lookAt(center);
    probe.updateProjectionMatrix();
    probe.updateMatrixWorld(true);
    let fits = true;
    for (const corner of corners) {
      const projected = corner.clone().project(probe);
      if (Math.abs(projected.x) > limitX || Math.abs(projected.y) > limitY) {
        fits = false;
        break;
      }
    }
    if (fits) high = distance;
    else low = distance;
  }

  const framing = subject.kind === 'focus' ? 1.06 : subject.kind === 'all' ? 0.9 : 0.92;
  const distance = THREE.MathUtils.clamp(high * framing, 3, 200);
  const orientation = new THREE.Matrix4().lookAt(
    center.clone().addScaledVector(CAMERA_DIRECTION, distance),
    center,
    new THREE.Vector3(0, 1, 0)
  );
  const right = new THREE.Vector3().setFromMatrixColumn(orientation, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(orientation, 1).normalize();
  const tan = Math.tan(THREE.MathUtils.degToRad(THREE_FOV / 2));
  const halfHeight = distance * tan;
  const halfWidth = halfHeight * aspect;
  const targetVector = center.clone()
    .addScaledVector(right, -safe.ndcX * halfWidth)
    .addScaledVector(up, -safe.ndcY * halfHeight);
  const positionVector = targetVector.clone().addScaledVector(CAMERA_DIRECTION, distance);
  const target: [number, number, number] = targetVector.toArray();
  const position: [number, number, number] = positionVector.toArray();
  return {
    mode: '3d',
    position,
    target,
    quaternion: quaternionFromLookAt(position, target, [0, 1, 0]),
    fov: THREE_FOV,
    elevationT: 1,
    focusPoint: subject.focusPoint
  };
}

export function computeCameraPose(request: PoseRequest): CameraPose | null {
  if (request.width < 2 || request.height < 2) return null;
  const subject = resolveSubject(request);
  if (!subject) return null;
  const safe = getSafeArea(request.width, request.height);
  return request.mode === 'plan'
    ? planPose(subject, safe, request.width, request.height)
    : threePose(subject, safe, request.width, request.height);
}
