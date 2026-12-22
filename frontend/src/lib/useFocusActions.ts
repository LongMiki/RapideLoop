import { useCallback } from 'react';
import type { FocusSource } from '@contracts';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';

export function useFocusActions() {
  const data = useTwinData();
  const focusEntity = useTwinStore((state) => state.focusEntity);

  const focusDevice = useCallback((deviceId: string, source: FocusSource = 'search') => {
    const device = data.deviceById.get(deviceId);
    if (!device) return;
    focusEntity(device.id, {
      source,
      floorId: String(device.floor),
      floorView: 'single'
    });
  }, [data.deviceById, focusEntity]);

  const focusEvent = useCallback((eventKey: string, source: FocusSource = 'log') => {
    const event = data.eventByKey.get(eventKey);
    if (!event) return;
    const device = data.deviceById.get(event.deviceId);
    const deviceEntity = data.entityById.get(event.deviceId);
    focusEntity(event.deviceId, {
      source,
      inspectId: `event:${event.key}`,
      floorId: deviceEntity?.floorId ?? String(device?.floor ?? '1F'),
      floorView: 'single'
    });
  }, [data.deviceById, data.entityById, data.eventByKey, focusEntity]);

  const focusSpace = useCallback((spaceId: string, source: FocusSource = 'search') => {
    const entity = data.entityById.get(spaceId);
    if (!entity || entity.kind !== 'space') return;
    focusEntity(entity.id, { source, floorId: entity.floorId, floorView: 'single' });
  }, [data.entityById, focusEntity]);

  const focusById = useCallback((entityId: string, source: FocusSource = 'search') => {
    const entity = data.entityById.get(entityId);
    if (!entity) return;
    focusEntity(entity.id, {
      source,
      floorId: entity.floorId,
      floorView: 'single'
    });
  }, [data.entityById, focusEntity]);

  const focusFloor = useCallback((floorId: string, source: FocusSource = 'system') => {
    const floorEntity = data.entityById.get(`floor:${floorId}`);
    if (floorEntity) {
      focusEntity(floorEntity.id, { source, floorId, floorView: 'single' });
      return;
    }
    useTwinStore.getState().setFloor(floorId, { preserveSelection: true });
  }, [data.entityById, focusEntity]);

  return { focusDevice, focusEvent, focusSpace, focusById, focusFloor };
}
