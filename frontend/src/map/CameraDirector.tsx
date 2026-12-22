import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { computeCameraPose, type CameraPose } from '@/lib/cameraMath';
import {
  beginCameraMove,
  finishCameraMove,
  publishTelemetry,
  recordCameraMoveFrame,
  recordFrame
} from '@/lib/telemetry';
import { registerCameraDebug } from '@/lib/cameraDebug';
import { useSceneMotion } from './SceneMotionContext';

export interface OrbitControlsHandle {
  enabled: boolean;
  target: THREE.Vector3;
  update: () => void;
}

interface CameraDirectorProps {
  controlsRef: RefObject<OrbitControlsHandle | null>;
}

interface PoseAnimation {
  from: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    fov: number;
    elevationT: number;
  };
  to: CameraPose;
  toPosition: THREE.Vector3;
  toQuaternion: THREE.Quaternion;
  start: number;
  duration: number;
  requestedDuration: number;
  kind: 'mode' | 'focus' | 'floor' | 'fit' | 'reset' | 'other';
  modeFrom: string;
  modeTo: string;
  focusPoint?: [number, number, number];
}

interface PreviousState {
  mode: string;
  floorId: string;
  floorView: string;
  focusedId: string | null;
  cameraNonce: number;
  width: number;
  height: number;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function screenFromWorld(camera: THREE.PerspectiveCamera, point: [number, number, number], width: number, height: number) {
  camera.updateMatrixWorld(true);
  const projected = new THREE.Vector3(...point).project(camera);
  if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return undefined;
  return {
    ndcX: Number(projected.x.toFixed(4)),
    ndcY: Number(projected.y.toFixed(4)),
    x: Number((((projected.x + 1) / 2) * width).toFixed(1)),
    y: Number((((1 - projected.y) / 2) * height).toFixed(1))
  };
}

export function CameraDirector({ controlsRef }: CameraDirectorProps) {
  const data = useTwinData();
  const motion = useSceneMotion();
  const { camera, gl, size } = useThree();
  const perspective = camera as THREE.PerspectiveCamera;
  const mode = useTwinStore((state) => state.mode);
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const focusedId = useTwinStore((state) => state.focusedId);
  const cameraNonce = useTwinStore((state) => state.cameraNonce);

  const focusEntity = useMemo(
    () => (focusedId ? data.entityById.get(focusedId) ?? null : null),
    [focusedId, data]
  );
  const focusEntityRef = useRef(focusEntity);
  focusEntityRef.current = focusEntity;
  const animationRef = useRef<PoseAnimation | null>(null);
  const previousRef = useRef<PreviousState | null>(null);
  const initialRef = useRef(true);
  const desiredPoseRef = useRef<CameraPose | null>(null);
  const currentTargetRef = useRef(new THREE.Vector3());
  const controlsPrimedRef = useRef(false);
  const reducedMotionRef = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const finishAnimationRef = useRef<(now: number, interrupted: boolean) => void>(() => {});

  const applyPose = useCallback((pose: CameraPose) => {
    perspective.position.fromArray(pose.position);
    perspective.quaternion.fromArray(pose.quaternion);
    perspective.fov = pose.fov;
    perspective.updateProjectionMatrix();
    perspective.updateMatrixWorld(true);
    motion.current.elevationT = pose.elevationT;
    currentTargetRef.current.fromArray(pose.target);
  }, [motion, perspective]);

  const syncControls = useCallback((pose: CameraPose) => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.target.fromArray(pose.target);
    controls.enabled = pose.mode === '3d' && animationRef.current === null;
    if (pose.mode === '3d') controls.update();
  }, [controlsRef]);

  const finishAnimation = useCallback((now: number, interrupted: boolean) => {
    const animation = animationRef.current;
    if (!animation) return;
    animationRef.current = null;
    applyPose(animation.to);
    syncControls(animation.to);
    const focusScreen = animation.to.focusPoint
      ? screenFromWorld(perspective, animation.to.focusPoint, size.width, size.height)
      : undefined;
    finishCameraMove({ endedAt: now, interrupted, focusScreen });
    publishTelemetry();
  }, [applyPose, perspective, size.height, size.width, syncControls]);

  finishAnimationRef.current = finishAnimation;

  // Initial pose and every persistent camera change flow through this effect.
  // It runs as a layout effect so the first paint already has the correct pose.
  useLayoutEffect(() => {
    const previous = previousRef.current;
    const focus = focusEntityRef.current;
    const pose = computeCameraPose({
      mode,
      floorId,
      floorView,
      floors: data.floors,
      focusEntity: floorView === 'single' ? focus : null,
      width: size.width,
      height: size.height
    });
    const nextPrevious: PreviousState = {
      mode,
      floorId,
      floorView,
      focusedId,
      cameraNonce,
      width: size.width,
      height: size.height
    };
    previousRef.current = nextPrevious;

    if (!pose) {
      animationRef.current = null;
      desiredPoseRef.current = null;
      if (initialRef.current && size.width > 2 && size.height > 2) initialRef.current = false;
      return;
    }

    if (initialRef.current) {
      initialRef.current = false;
      desiredPoseRef.current = pose;
      applyPose(pose);
      syncControls(pose);
      controlsPrimedRef.current = Boolean(controlsRef.current);
      const initialMove = beginCameraMove({
        kind: 'initial',
        requestedDurationMs: 0,
        modeFrom: mode,
        modeTo: mode,
        focusPoint: pose.focusPoint,
        wallScaleFrom: motion.current.elevationT,
        wallScaleTo: pose.elevationT,
        startedAt: performance.now()
      });
      initialMove._frameTimes = [initialMove.startedAt];
      finishCameraMove({ endedAt: performance.now() });
      publishTelemetry();
      return;
    }

    const modeChanged = previous?.mode !== mode;
    const floorChanged = previous?.floorId !== floorId || previous?.floorView !== floorView;
    const focusStarted = previous?.focusedId !== focusedId && focusedId !== null;
    const focusCleared = previous?.focusedId !== null && focusedId === null;
    const nonceChanged = previous?.cameraNonce !== cameraNonce;
    let kind: PoseAnimation['kind'] = 'other';
    let duration = 450;
    if (modeChanged) {
      kind = 'mode';
      duration = 620;
    } else if (focusStarted) {
      kind = 'focus';
      duration = 560;
    } else if (floorChanged) {
      kind = 'floor';
      duration = 450;
    } else if (focusCleared) {
      kind = 'fit';
      duration = 450;
    } else if (nonceChanged) {
      kind = 'fit';
      duration = 450;
    } else if (previous && (previous.width !== size.width || previous.height !== size.height)) {
      kind = 'other';
      duration = 240;
    }
    const requestedDuration = reducedMotionRef.current ? 0 : duration;
    const now = performance.now();
    const from = {
      position: perspective.position.clone(),
      quaternion: perspective.quaternion.clone(),
      fov: perspective.fov,
      elevationT: motion.current.elevationT
    };
    const animation: PoseAnimation = {
      from,
      to: pose,
      toPosition: new THREE.Vector3(...pose.position),
      toQuaternion: new THREE.Quaternion(...pose.quaternion),
      start: now,
      duration: requestedDuration,
      requestedDuration,
      kind,
      modeFrom: previous?.mode ?? mode,
      modeTo: mode,
      focusPoint: pose.focusPoint
    };
    animationRef.current = animation;
    desiredPoseRef.current = pose;
    controlsPrimedRef.current = false;
    if (controlsRef.current) controlsRef.current.enabled = false;
    beginCameraMove({
      kind,
      requestedDurationMs: requestedDuration,
      modeFrom: animation.modeFrom,
      modeTo: animation.modeTo,
      focusPoint: pose.focusPoint,
      wallScaleFrom: from.elevationT,
      wallScaleTo: pose.elevationT,
      startedAt: now
    });
    publishTelemetry();
    if (requestedDuration === 0) {
      finishAnimation(now, false);
    }
  }, [
    applyPose,
    cameraNonce,
    controlsRef,
    data.floors,
    floorId,
    floorView,
    focusedId,
    mode,
    motion,
    perspective,
    size.height,
    size.width,
    syncControls
  ]);

  // Subsequent effects above may have run before controls existed; the frame
  // loop performs a one-time prime and records transition frames.
  useFrame(() => {
    const now = performance.now();
    const animation = animationRef.current;
    if (animation) {
      const progress = animation.duration <= 0
        ? 1
        : THREE.MathUtils.clamp((now - animation.start) / animation.duration, 0, 1);
      const eased = easeInOutCubic(progress);
      perspective.position.lerpVectors(animation.from.position, animation.toPosition, eased);
      perspective.quaternion.slerpQuaternions(animation.from.quaternion, animation.toQuaternion, eased);
      perspective.fov = THREE.MathUtils.lerp(animation.from.fov, animation.to.fov, eased);
      perspective.updateProjectionMatrix();
      perspective.updateMatrixWorld(true);
      motion.current.elevationT = THREE.MathUtils.lerp(animation.from.elevationT, animation.to.elevationT, eased);
      recordCameraMoveFrame(now);
      if (progress >= 1) finishAnimationRef.current(now, false);
    } else {
      recordFrame(now);
      const controls = controlsRef.current;
      if (controls?.enabled) currentTargetRef.current.copy(controls.target);
    }
    if (!controlsPrimedRef.current && controlsRef.current && !animationRef.current && desiredPoseRef.current) {
      syncControls(desiredPoseRef.current);
      controlsPrimedRef.current = true;
    }
  });

  useEffect(() => registerCameraDebug(() => {
    const state = useTwinStore.getState();
    const target = state.mode === 'plan'
      ? currentTargetRef.current
      : (controlsRef.current?.target ?? currentTargetRef.current);
    return {
      mode: state.mode,
      floorId: state.floorId,
      floorView: state.floorView,
      position: perspective.position.toArray() as [number, number, number],
      target: target.toArray() as [number, number, number],
      fov: perspective.fov,
      elevationT: motion.current.elevationT
    };
  }), [controlsRef, motion, perspective]);

  // Interruptible camera transitions: a pointer/wheel/key interaction in the
  // middle of the glides finishes at the destination and hands control back.
  useEffect(() => {
    const canvas = gl.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', '12 号楼室内数字孪生地图。方向键平移，Shift 加方向键旋转，加减号缩放。');
    const focusCanvas = () => {
      if (document.activeElement !== canvas) canvas.focus({ preventScroll: true });
    };
    const interrupt = () => {
      if (animationRef.current) finishAnimationRef.current(performance.now(), true);
    };
    canvas.addEventListener('pointerdown', focusCanvas, { capture: true });
    canvas.addEventListener('pointerdown', interrupt, { capture: true });
    canvas.addEventListener('wheel', interrupt, { capture: true, passive: true });
    canvas.addEventListener('keydown', interrupt, { capture: true });
    return () => {
      canvas.removeEventListener('pointerdown', focusCanvas, { capture: true });
      canvas.removeEventListener('pointerdown', interrupt, { capture: true });
      canvas.removeEventListener('wheel', interrupt, { capture: true });
      canvas.removeEventListener('keydown', interrupt, { capture: true });
    };
  }, [gl]);

  // Plan navigation (mouse, touch, pinch, wheel) and keyboard pan/zoom.
  useEffect(() => {
    const canvas = gl.domElement;
    const active = new Map<number, { x: number; y: number; prevX: number; prevY: number }>();
    let pinchPrevious: { centerX: number; centerY: number; distance: number } | null = null;
    const isPlan = () => useTwinStore.getState().mode === 'plan';

    const planHeight = () => Math.max(0.1, perspective.position.y - currentTargetRef.current.y);

    const panByPixels = (dx: number, dy: number) => {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const height = planHeight();
      const tan = Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2));
      const worldPerPixel = (2 * height * tan) / Math.max(1, size.height);
      const target = currentTargetRef.current;
      target.x -= dx * worldPerPixel;
      target.z -= dy * worldPerPixel;
      perspective.position.x = target.x;
      perspective.position.z = target.z;
    };

    const zoomBy = (factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const target = currentTargetRef.current;
      const nextHeight = THREE.MathUtils.clamp(planHeight() * factor, 7, 300);
      perspective.position.y = target.y + nextHeight;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!isPlan()) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      canvas.focus({ preventScroll: true });
      active.set(event.pointerId, { x: event.clientX, y: event.clientY, prevX: event.clientX, prevY: event.clientY });
      try { canvas.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      if (active.size === 2) {
        const points = [...active.values()];
        pinchPrevious = {
          centerX: (points[0].x + points[1].x) / 2,
          centerY: (points[0].y + points[1].y) / 2,
          distance: Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
        };
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!isPlan() || !active.has(event.pointerId)) return;
      const item = active.get(event.pointerId)!;
      item.prevX = item.x;
      item.prevY = item.y;
      item.x = event.clientX;
      item.y = event.clientY;
      if (active.size === 1) {
        const dx = event.clientX - item.prevX;
        const dy = event.clientY - item.prevY;
        if (Math.abs(dx) + Math.abs(dy) > 0.1) panByPixels(dx, dy);
        return;
      }
      if (active.size >= 2) {
        const points = [...active.values()].slice(0, 2);
        const centerX = (points[0].x + points[1].x) / 2;
        const centerY = (points[0].y + points[1].y) / 2;
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        if (pinchPrevious) {
          panByPixels(centerX - pinchPrevious.centerX, centerY - pinchPrevious.centerY);
          if (pinchPrevious.distance > 0 && distance > 0) zoomBy(pinchPrevious.distance / distance);
        }
        pinchPrevious = { centerX, centerY, distance };
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      active.delete(event.pointerId);
      pinchPrevious = null;
      if (active.size === 1) {
        const remaining = [...active.values()][0];
        pinchPrevious = null;
        remaining.prevX = remaining.x;
        remaining.prevY = remaining.y;
      }
      try { canvas.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    };

    const onWheel = (event: WheelEvent) => {
      if (!isPlan()) return;
      event.preventDefault();
      zoomBy(Math.exp(event.deltaY * 0.0012));
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target !== canvas) return;
      if (event.key === '+' || event.key === '=') {
        if (isPlan()) {
          zoomBy(0.88);
        } else {
          const target = controlsRef.current?.target ?? currentTargetRef.current;
          const offset = perspective.position.clone().sub(target);
          const targetDistance = THREE.MathUtils.clamp(offset.length() * 0.88, 5, 160);
          offset.setLength(targetDistance);
          perspective.position.copy(target).add(offset);
          controlsRef.current?.target.copy(target);
          controlsRef.current?.update();
        }
        event.preventDefault();
        return;
      }
      if (event.key === '-' || event.key === '_') {
        if (isPlan()) {
          zoomBy(1.14);
        } else {
          const target = controlsRef.current?.target ?? currentTargetRef.current;
          const offset = perspective.position.clone().sub(target);
          const targetDistance = THREE.MathUtils.clamp(offset.length() * 1.14, 5, 160);
          offset.setLength(targetDistance);
          perspective.position.copy(target).add(offset);
          controlsRef.current?.target.copy(target);
          controlsRef.current?.update();
        }
        event.preventDefault();
        return;
      }
      if (isPlan()) {
        const step = event.shiftKey ? 12 : 44;
        if (event.key === 'ArrowLeft') {
          panByPixels(-step, 0);
          event.preventDefault();
        } else if (event.key === 'ArrowRight') {
          panByPixels(step, 0);
          event.preventDefault();
        } else if (event.key === 'ArrowUp') {
          panByPixels(0, -step);
          event.preventDefault();
        } else if (event.key === 'ArrowDown') {
          panByPixels(0, step);
          event.preventDefault();
        }
        return;
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const controls = controlsRef.current;
      if (!controls) return;
      event.preventDefault();
      const target = controls.target;
      if (event.shiftKey) {
        const offset = perspective.position.clone().sub(target);
        const spherical = new THREE.Spherical().setFromVector3(offset);
        const angle = event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 0.09 : 0.075;
        if (event.key === 'ArrowLeft') spherical.theta -= angle;
        if (event.key === 'ArrowRight') spherical.theta += angle;
        if (event.key === 'ArrowUp') spherical.phi = THREE.MathUtils.clamp(spherical.phi - angle, 0.2, Math.PI * 0.48);
        if (event.key === 'ArrowDown') spherical.phi = THREE.MathUtils.clamp(spherical.phi + angle, 0.2, Math.PI * 0.48);
        offset.setFromSpherical(spherical);
        perspective.position.copy(target).add(offset);
        perspective.lookAt(target);
      } else {
        const distance = perspective.position.distanceTo(target);
        const worldPerPixel = (2 * distance * Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2))) / Math.max(1, size.height);
        const step = worldPerPixel * (event.shiftKey ? 72 : 44);
        const right = new THREE.Vector3().setFromMatrixColumn(perspective.matrixWorld, 0).normalize();
        const up = new THREE.Vector3().setFromMatrixColumn(perspective.matrixWorld, 1).normalize();
        const move = new THREE.Vector3();
        if (event.key === 'ArrowLeft') move.addScaledVector(right, -step);
        if (event.key === 'ArrowRight') move.addScaledVector(right, step);
        if (event.key === 'ArrowUp') move.addScaledVector(up, step);
        if (event.key === 'ArrowDown') move.addScaledVector(up, -step);
        target.add(move);
        perspective.position.add(move);
      }
      controls.update();
      currentTargetRef.current.copy(target);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKeyDown);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKeyDown);
    };
  }, [gl, perspective, controlsRef, size.height]);

  return null;
}
