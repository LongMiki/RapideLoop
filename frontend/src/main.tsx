import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HashRouter } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import * as Tooltip from '@radix-ui/react-tooltip';
import '../../spikes/shared/design-tokens.css';
import './styles/app.css';
import './styles/map.css';
import './styles/panels.css';
import './styles/phase2.css';
import './styles/response.css';
import { App } from './App';
import { TwinDataProvider } from './data/DataProvider';
import { useTwinStore } from './stores/useTwinStore';
import { parseMonitorUrl, readMonitorHash } from './lib/url';
import { getTelemetrySnapshot } from './lib/telemetry';
import { getCameraDebug } from './lib/cameraDebug';

// Restore deep-link state before React mounts so the first painted frame is the
// shared URL state, not the default floor.
try {
  const initial = readMonitorHash(window.location.hash);
  if (initial.search || (initial.pathname !== '/' && initial.pathname !== '')) {
    const parsed = parseMonitorUrl(initial.search);
    useTwinStore.getState().hydrate({
      mode: parsed.mode,
      floorId: parsed.floorId,
      focusedId: parsed.focusedId,
      selectedId: parsed.selectedId,
      layers: parsed.layers,
      timePreset: parsed.timePreset
    });
  }
} catch {
  // A malformed hash should not prevent the shell from opening.
}

try {
  const storedTheme = window.localStorage.getItem('rapideloop-theme');
  if (storedTheme === 'light' || storedTheme === 'dark') {
    useTwinStore.setState({ theme: storedTheme });
  }
} catch {
  // Theme persistence is best-effort.
}
document.documentElement.dataset.theme = useTwinStore.getState().theme;
document.documentElement.style.colorScheme = useTwinStore.getState().theme;

try {
  const storedNotes = window.localStorage.getItem('rapideloop-notes');
  if (storedNotes) {
    const parsed = JSON.parse(storedNotes) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      useTwinStore.setState({ notes: parsed as Record<string, string> });
    }
  }
} catch {
  // Duty notes are a demo convenience; malformed storage must not block boot.
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1
    }
  }
});

// Read-only diagnostics used by the Phase 1 acceptance script and by reviewers.
(window as unknown as { __rapideloop: unknown }).__rapideloop = {
  version: 'phase2',
  getState: () => useTwinStore.getState(),
  getTelemetry: () => getTelemetrySnapshot(),
  getCamera: () => getCameraDebug()
};

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider delayDuration={320} skipDelayDuration={120}>
        <TwinDataProvider>
          <HashRouter>
            <App />
          </HashRouter>
        </TwinDataProvider>
      </Tooltip.Provider>
    </MotionConfig>
  </QueryClientProvider>
);
