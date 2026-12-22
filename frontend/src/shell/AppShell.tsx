import { Outlet, useLocation } from 'react-router-dom';
import { MapStage } from '@/map/MapStage';
import { ImportWorkspace } from '@/import/ImportWorkspace';
import { SideRail } from './SideRail';
import { Topbar } from './Topbar';
import { Inspector } from './Inspector';
import { TimelineLens } from './TimelineLens';
import { SearchCommandDialog } from './SearchCommandDialog';
import { SeverityCommandBar } from './SeverityCommandBar';

export function AppShell() {
  const location = useLocation();
  const importMode = location.pathname === '/import';
  const monitorMode = location.pathname === '/monitor';
  return (
    <div className="ops-shell">
      <SideRail />
      <div className="ops-workspace">
        <Topbar />
        {importMode ? (
          <ImportWorkspace />
        ) : (
          <div className="ops-body">
            <div className="ops-map-column">
              {monitorMode && <SeverityCommandBar />}
              <MapStage>
                <Outlet />
              </MapStage>
              <TimelineLens />
            </div>
            <Inspector />
          </div>
        )}
      </div>
      <SearchCommandDialog />
    </div>
  );
}
