export interface CameraDebugSnapshot {
  mode: string;
  floorId: string;
  floorView: string;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  elevationT: number;
}

let provider: (() => CameraDebugSnapshot | null) | null = null;

export function registerCameraDebug(fn: () => CameraDebugSnapshot | null): () => void {
  provider = fn;
  return () => {
    if (provider === fn) provider = null;
  };
}

export function getCameraDebug(): CameraDebugSnapshot | null {
  return provider?.() ?? null;
}
