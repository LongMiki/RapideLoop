import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useTwinStore } from '@/stores/useTwinStore';

export function GlobalShortcuts() {
  const location = useLocation();
  const importMode = location.pathname === '/import';

  useEffect(() => {
    if (importMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );
      if (editing || event.isComposing) return;

      const state = useTwinStore.getState();
      const lower = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && lower === 'k') {
        event.preventDefault();
        state.setSearchOpen(true);
        return;
      }
      if (state.searchOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (lower === 'm') {
        state.setMode(state.mode === '3d' ? 'plan' : '3d');
        event.preventDefault();
      } else if (lower === 'r') {
        state.resetView();
        event.preventDefault();
      } else if (lower === 't') {
        state.topView();
        event.preventDefault();
      } else if (lower === 'f') {
        state.fitScope();
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importMode]);

  return null;
}
