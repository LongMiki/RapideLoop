import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTwinStore } from '@/stores/useTwinStore';
import { encodeMonitorSearch, parseMonitorUrl, sameParsedState } from '@/lib/url';
import { APP_ROUTES } from '@/shell/navigation';

/**
 * Keep the store and the hash URL in sync.
 *
 * - focus/select are explicit history entries (push), as frozen in the
 *   Phase 0 URL contract; mode/floor/layers/time use replace.
 * - Popstate/back restores the state from the URL.
 * - initial hash is parsed before React mounts (see main.tsx), so deep links
 *   do not flash the default floor.
 */
export function UrlSync() {
  const location = useLocation();
  const navigate = useNavigate();
  const initialized = useRef(false);

  const mode = useTwinStore((state) => state.mode);
  const floorId = useTwinStore((state) => state.floorId);
  const focusedId = useTwinStore((state) => state.focusedId);
  const selectedId = useTwinStore((state) => state.selectedId);
  const layers = useTwinStore((state) => state.layers);
  const timePreset = useTwinStore((state) => state.timePreset);

  useEffect(() => {
    if (!APP_ROUTES.includes(location.pathname)) return;
    const parsed = parseMonitorUrl(location.search);
    const active = useTwinStore.getState();
    if (!sameParsedState(parsed, active)) {
      active.hydrate({
        mode: parsed.mode,
        floorId: parsed.floorId,
        focusedId: parsed.focusedId,
        selectedId: parsed.selectedId,
        layers: parsed.layers,
        timePreset: parsed.timePreset
      });
    }
    initialized.current = true;
  }, [location.key, location.pathname, location.search]);

  useEffect(() => {
    if (!initialized.current || !APP_ROUTES.includes(location.pathname)) return;
    const state = useTwinStore.getState();
    const next = encodeMonitorSearch(state);
    if (next === location.search) return;
    navigate(
      { pathname: location.pathname, search: next },
      { replace: state.historyMode !== 'push' }
    );
    if (state.historyMode !== 'replace') {
      useTwinStore.setState({ historyMode: 'replace' });
    }
  }, [mode, floorId, focusedId, selectedId, layers, timePreset, location.pathname, location.search, navigate]);

  // Deliberately no DOM: this bridge only exists for deep links and history.
  return null;
}
