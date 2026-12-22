import { useMemo } from 'react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import type { DeviceFixture } from '@/types';

/** Returns the alarm-bearing device behind the current inspector selection. */
export function useSelectedAlarmDevice(): DeviceFixture | null {
  const selectedId = useTwinStore((state) => state.selectedId);
  const data = useTwinData();
  return useMemo(() => {
    if (!selectedId) return null;
    const entity = data.entityById.get(selectedId);
    if (entity?.kind === 'device') return entity.device?.severity ? entity.device : null;
    if (entity?.kind === 'event' && entity.event) {
      const device = data.deviceById.get(entity.event.deviceId);
      return device?.severity ? device : null;
    }
    return null;
  }, [data, selectedId]);
}
