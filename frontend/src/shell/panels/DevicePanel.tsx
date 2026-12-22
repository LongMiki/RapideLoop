import { useMemo, useState } from 'react';
import {
  Elevator,
  MagnifyingGlass,
  Table,
  WifiHigh,
  WifiSlash
} from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { deviceMatchesFilters } from '@/lib/filters';
import { SEVERITY_LABEL } from '@/lib/severity';
import { FilterSummary } from '../FilterSummary';
import { DeviceTableDialog } from './DeviceTableDialog';

export function DevicePanel() {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const filters = useTwinStore((state) => state.filters);
  const setFloorFilters = useTwinStore((state) => state.setFloorFilters);
  const toggleFloorFilter = useTwinStore((state) => state.toggleFloorFilter);
  const { focusDevice } = useFocusActions();
  const [query, setQuery] = useState('');
  const [tableOpen, setTableOpen] = useState(false);

  const floors = useMemo(() => {
    const set = new Set(data.devices.map((device) => String(device.floor)));
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [data.devices]);

  const devices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.devices
      .filter((device) => deviceMatchesFilters(device, filters, data.events))
      .filter((device) => {
        if (!needle) return true;
        return [device.id, device.label, device.location, device.floor]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => {
        const floorOrder = String(a.floor).localeCompare(String(b.floor), undefined, { numeric: true });
        return floorOrder || a.id.localeCompare(b.id);
      });
  }, [data.devices, data.events, filters, query]);

  return (
    <aside className="context-panel device-panel" data-panel="devices" aria-label="设备索引">
      <header className="context-panel__header">
        <div>
          <span className="eyebrow"><Elevator size={13} /> 设备目录</span>
          <h2>电梯索引</h2>
        </div>
        <div className="context-panel__actions">
          <button
            type="button"
            className="panel-icon-button"
            onClick={() => setTableOpen(true)}
            aria-label="打开设备密集表格"
            title="打开设备密集表格"
          >
            <Table size={16} />
          </button>
          <span className="count-badge">{devices.length}</span>
        </div>
      </header>
      <div className="panel-search">
        <MagnifyingGlass size={15} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="编号 / 名称 / 位置"
          aria-label="筛选设备"
        />
      </div>
      <div className="filter-chips" role="group" aria-label="共享楼层筛选">
        <button
          type="button"
          className={!filters.floors.length ? 'is-active' : ''}
          onClick={() => setFloorFilters([])}
        >
          全部
        </button>
        {floors.map((item) => (
          <button
            key={item}
            type="button"
            className={filters.floors.includes(item) ? 'is-active' : ''}
            onClick={() => toggleFloorFilter(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <FilterSummary compact />
      <div className="device-list">
        {devices.map((device) => {
          const active = selectedId === device.id;
          const offline = device.connectivity === 'offline';
          return (
            <button
              key={device.id}
              type="button"
              className={`device-row${active ? ' is-active' : ''}`}
              onClick={() => focusDevice(device.id, 'list')}
              aria-current={active ? 'true' : undefined}
            >
              <span className="device-row__status">
                {offline ? <WifiSlash size={14} /> : <WifiHigh size={14} />}
              </span>
              <span className="device-row__body">
                <span className="device-row__top">
                  <strong>{device.id}</strong>
                  <em>{device.floor}</em>
                  {device.severity ? (
                    <span className={`severity-pill severity-${device.severity}`}>{SEVERITY_LABEL[device.severity]}</span>
                  ) : (
                    <span className="severity-pill severity-none">无告警</span>
                  )}
                </span>
                <span className="device-row__label">{device.label}</span>
                <span className="device-row__location">{device.location}{offline ? ' · 离线' : ''}</span>
              </span>
            </button>
          );
        })}
        {!devices.length && <div className="panel-empty">没有符合条件的设备</div>}
      </div>
      <footer className="context-panel__footer">
        共 {devices.length} 台 · {data.devices.filter((device) => device.connectivity === 'offline').length} 台离线
      </footer>
      <DeviceTableDialog open={tableOpen} onOpenChange={setTableOpen} />
    </aside>
  );
}
