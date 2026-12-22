import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useTwinStore } from '@/stores/useTwinStore';
import { AppShell } from '@/shell/AppShell';
import { UrlSync } from '@/shell/UrlSync';
import { GlobalShortcuts } from '@/shell/GlobalShortcuts';
import { AlertQueuePanel } from '@/shell/panels/AlertQueuePanel';
import { DevicePanel } from '@/shell/panels/DevicePanel';
import { LogPanel } from '@/shell/panels/LogPanel';
import { AnalysisPanel } from '@/shell/panels/AnalysisPanel';
import { PermissionsPanel } from '@/shell/panels/PermissionsPanel';
import { SettingsPanel } from '@/shell/panels/SettingsPanel';

function RedirectToMonitor() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/monitor', search: location.search }} replace />;
}

export function App() {
  const theme = useTwinStore((state) => state.theme);
  const notes = useTwinStore((state) => state.notes);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      window.localStorage.setItem('rapideloop-theme', theme);
    } catch {
      // Theme persistence is optional; storage can be unavailable in locked-down contexts.
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem('rapideloop-notes', JSON.stringify(notes));
    } catch {
      // Notes remain in the session if storage is unavailable.
    }
  }, [notes]);

  return (
    <>
      <UrlSync />
      <GlobalShortcuts />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/monitor" element={<AlertQueuePanel />} />
          <Route path="/devices" element={<DevicePanel />} />
          <Route path="/logs" element={<LogPanel />} />
          <Route path="/analysis" element={<AnalysisPanel />} />
          <Route path="/import" element={<></>} />
          <Route path="/permissions" element={<PermissionsPanel />} />
          <Route path="/settings" element={<SettingsPanel />} />
        </Route>
        <Route path="/" element={<RedirectToMonitor />} />
        <Route path="*" element={<RedirectToMonitor />} />
      </Routes>
    </>
  );
}
