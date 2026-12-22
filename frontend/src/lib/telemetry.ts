export interface ScreenPoint {
  x: number;
  y: number;
  ndcX: number;
  ndcY: number;
}

export interface CameraMoveTelemetry {
  id: number;
  kind: 'initial' | 'mode' | 'focus' | 'floor' | 'fit' | 'reset' | 'other';
  requestedDurationMs: number;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  frameCount: number;
  avgFrameIntervalMs?: number;
  maxFrameIntervalMs?: number;
  fps?: number;
  interrupted?: boolean;
  modeFrom: string;
  modeTo: string;
  focusPoint?: [number, number, number];
  focusScreen?: ScreenPoint;
  wallScaleFrom: number;
  wallScaleTo: number;
  _frameTimes?: number[];
}

interface TelemetryState {
  lastMove: CameraMoveTelemetry | null;
  moveCounter: number;
  rollingIntervals: number[];
  lastFrameAt: number | null;
  rollingFps: number;
}

const state: TelemetryState = {
  lastMove: null,
  moveCounter: 0,
  rollingIntervals: [],
  lastFrameAt: null,
  rollingFps: 0
};

export const telemetry = state;

export function recordFrame(now: number): void {
  if (state.lastFrameAt !== null) {
    const interval = now - state.lastFrameAt;
    if (interval > 0 && interval < 2000) {
      state.rollingIntervals.push(interval);
      if (state.rollingIntervals.length > 120) state.rollingIntervals.shift();
      const window = state.rollingIntervals.slice(-60);
      const average = window.reduce((sum, value) => sum + value, 0) / window.length;
      state.rollingFps = average > 0 ? Math.round(1000 / average) : 0;
    }
  }
  state.lastFrameAt = now;
}

export function beginCameraMove(input: {
  kind: CameraMoveTelemetry['kind'];
  requestedDurationMs: number;
  modeFrom: string;
  modeTo: string;
  focusPoint?: [number, number, number];
  wallScaleFrom: number;
  wallScaleTo: number;
  startedAt?: number;
}): CameraMoveTelemetry {
  state.moveCounter += 1;
  const startedAt = input.startedAt ?? performance.now();
  const move: CameraMoveTelemetry = {
    id: state.moveCounter,
    kind: input.kind,
    requestedDurationMs: input.requestedDurationMs,
    startedAt,
    frameCount: 0,
    modeFrom: input.modeFrom,
    modeTo: input.modeTo,
    focusPoint: input.focusPoint,
    wallScaleFrom: input.wallScaleFrom,
    wallScaleTo: input.wallScaleTo,
    _frameTimes: [startedAt]
  };
  state.lastMove = move;
  return move;
}

export function recordCameraMoveFrame(now: number): void {
  const move = state.lastMove;
  if (move && move.endedAt === undefined) {
    move._frameTimes = move._frameTimes ?? [];
    move._frameTimes.push(now);
  }
  recordFrame(now);
}

export function finishCameraMove(input: {
  endedAt?: number;
  interrupted?: boolean;
  focusScreen?: ScreenPoint;
}): void {
  const move = state.lastMove;
  if (!move || move.endedAt !== undefined) return;
  const endedAt = input.endedAt ?? performance.now();
  const times = move._frameTimes ?? [];
  const intervals = times.slice(1).map((time, index) => time - times[index]);
  const average = intervals.length
    ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length
    : Math.max(0, endedAt - move.startedAt);
  move.endedAt = endedAt;
  move.durationMs = Math.round(endedAt - move.startedAt);
  move.frameCount = times.length;
  move.avgFrameIntervalMs = Number(average.toFixed(2));
  move.maxFrameIntervalMs = Number((intervals.length ? Math.max(...intervals) : average).toFixed(2));
  move.fps = average > 0 ? Math.round(1000 / average) : undefined;
  move.interrupted = input.interrupted;
  if (input.focusScreen) move.focusScreen = input.focusScreen;
  delete move._frameTimes;
}

export function getTelemetrySnapshot() {
  const move = state.lastMove ? { ...state.lastMove } : null;
  if (move) delete move._frameTimes;
  return {
    lastMove: move,
    rollingFps: state.rollingFps,
    moveCounter: state.moveCounter
  };
}

export function publishTelemetry(): void {
  globalThis.__rapideloopTelemetry = getTelemetrySnapshot();
}

declare global {
  var __rapideloopTelemetry:
    | {
        lastMove: CameraMoveTelemetry | null;
        rollingFps: number;
        moveCounter: number;
      }
    | undefined;
}
