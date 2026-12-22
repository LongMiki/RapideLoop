import { createContext, useContext, useRef, type MutableRefObject, type ReactNode } from 'react';
import { PLAN_ELEVATION } from '@/lib/cameraMath';

export interface SceneMotion {
  elevationT: number;
}

const defaultMotion: SceneMotion = { elevationT: 1 };
const SceneMotionContext = createContext<MutableRefObject<SceneMotion>>({ current: defaultMotion });

export function SceneMotionProvider({ children, initial = 1 }: { children: ReactNode; initial?: number }) {
  const ref = useRef<SceneMotion>({ elevationT: initial });
  return <SceneMotionContext.Provider value={ref}>{children}</SceneMotionContext.Provider>;
}

export function useSceneMotion(): MutableRefObject<SceneMotion> {
  return useContext(SceneMotionContext);
}

export function elevationScale(elevationT: number): number {
  return PLAN_ELEVATION + (1 - PLAN_ELEVATION) * elevationT;
}

export function labelHeight(elevationT: number): number {
  return 0.35 + 1.35 * elevationT;
}
