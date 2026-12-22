import { useMemo } from 'react';
import { MapPin } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useSelectedAlarmDevice } from '@/lib/useSelectedAlarmDevice';
import { buildRescueRoute } from '@/lib/rescueRoute';
import { SEVERITY_META } from '@/lib/severity';
import { SeverityGlyph } from '@/components/SeverityGlyph';

export function RescueRouteChip() {
  const data = useTwinData();
  const activeDevice = useSelectedAlarmDevice();
  const floorView = useTwinStore((state) => state.floorView);
  const floorId = useTwinStore((state) => state.floorId);
  const route = useMemo(() => {
    if (!activeDevice?.severity || floorView !== 'single' || String(activeDevice.floor) !== floorId) return null;
    const floor = data.floorById.get(floorId);
    const placement = data.devicePlacementById.get(activeDevice.id);
    return floor && placement ? buildRescueRoute(floor, activeDevice, placement) : null;
  }, [activeDevice, data.devicePlacementById, data.floorById, floorId, floorView]);
  if (!route || !activeDevice?.severity) return null;
  const meta = SEVERITY_META[activeDevice.severity];
  return (
    <div className={`rescue-route-chip severity-${activeDevice.severity}`} role="status">
      <SeverityGlyph severity={activeDevice.severity} size={15} />
      <span className="rescue-route-chip__label">
        {route.label} · {route.summary}
      </span>
      <span className="rescue-route-chip__note"><MapPin size={12} weight="fill" /> 示意路线 · ETA 待核验</span>
      <span className="sr-only">{meta.guidance}</span>
    </div>
  );
}
