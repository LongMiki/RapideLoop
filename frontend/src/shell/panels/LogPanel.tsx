import { useEffect, useMemo, useState } from 'react';
import { ClockCounterClockwise, Crosshair, MagnifyingGlass, WarningCircle } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { eventMatchesFilters } from '@/lib/filters';
import { SEVERITY_LABEL, severityClass } from '@/lib/severity';
import { FilterSummary } from '../FilterSummary';

type EventFilter = 'all' | 'alarm' | 'record';

export function LogPanel() {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const focusedId = useTwinStore((state) => state.focusedId);
  const focusSource = useTwinStore((state) => state.focusSource);
  const filters = useTwinStore((state) => state.filters);
  const setDeviceFilter = useTwinStore((state) => state.setDeviceFilter);
  const { focusDevice, focusEvent } = useFocusActions();
  const [filter, setFilter] = useState<EventFilter>('all');
  const [followSelection, setFollowSelection] = useState(true);
  const [query, setQuery] = useState('');

  const selectedEntity = selectedId ? data.entityById.get(selectedId) : undefined;
  const selectedDevice = selectedEntity?.device
    ?? data.deviceById.get(selectedId ?? '')
    ?? data.deviceById.get(focusedId ?? '');

  // Map selection reverse-lookup: a device selected on the map narrows the
  // event flow automatically. Other entry points only show the banner, so
  // clicking a log does not unexpectedly collapse the list around itself.
  useEffect(() => {
    if (!followSelection || focusSource !== 'map') return;
    setDeviceFilter(selectedDevice ? [selectedDevice.id] : []);
  }, [focusSource, followSelection, selectedDevice, setDeviceFilter]);

  const events = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.events
      .filter((event) => filter === 'all' || (filter === 'alarm' ? event.severity !== null : event.severity === null))
      .filter((event) => eventMatchesFilters(event, data.deviceById.get(event.deviceId), filters))
      .filter((event) => {
        if (!needle) return true;
        const device = data.deviceById.get(event.deviceId);
        return [event.id, event.title, event.status, event.deviceId, device?.label ?? '', event.time]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .slice()
      .sort((a, b) => b.time.localeCompare(a.time));
  }, [data.deviceById, data.events, filter, filters, query]);

  return (
    <aside className="context-panel log-panel" data-panel="logs" aria-label="事件记录">
      <header className="context-panel__header">
        <div>
          <span className="eyebrow"><ClockCounterClockwise size={13} /> 当班记录</span>
          <h2>事件时间线</h2>
        </div>
        <span className="count-badge">{events.length}</span>
      </header>
      <div className="panel-search">
        <MagnifyingGlass size={15} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="编号 / 标题 / 设备 / 时间"
          aria-label="筛选事件"
        />
      </div>
      <div className="filter-chips" role="group" aria-label="事件类型筛选">
        <button type="button" className={filter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')}>全部</button>
        <button type="button" className={filter === 'alarm' ? 'is-active' : ''} onClick={() => setFilter('alarm')}>告警</button>
        <button type="button" className={filter === 'record' ? 'is-active' : ''} onClick={() => setFilter('record')}>记录</button>
        <button
          type="button"
          className={followSelection ? 'is-active' : ''}
          onClick={() => setFollowSelection((value) => !value)}
          aria-pressed={followSelection}
          title="地图选中设备时，将事件流收窄到该设备"
        >
          跟随地图
        </button>
      </div>
      {selectedDevice && (
        <div className="log-focus-banner">
          <div>
            <span>{focusSource === 'map' ? '地图选中' : '当前关注'}</span>
            <strong>{selectedDevice.label} · {selectedDevice.id}</strong>
          </div>
          <button
            type="button"
            className="panel-action panel-action--small"
            onClick={() => focusDevice(selectedDevice.id, 'list')}
          >
            <Crosshair size={12} /> 再定位
          </button>
        </div>
      )}
      <FilterSummary compact />
      <div className="log-list" role="feed" aria-label="事件时间线">
        {events.map((event) => {
          const device = data.deviceById.get(event.deviceId);
          const active = selectedId === `event:${event.key}` || selectedId === event.deviceId;
          return (
            <button
              key={event.key}
              type="button"
              className={`log-row${active ? ' is-active' : ''}`}
              onClick={() => focusEvent(event.key, 'log')}
              aria-current={active ? 'true' : undefined}
            >
              <span className="log-row__rail" aria-hidden="true"><i /></span>
              <span className="log-row__time">{event.time}</span>
              <span className="log-row__body">
                <span className="log-row__title">
                  <strong>{event.title}</strong>
                  <em>{event.id}</em>
                </span>
                <span className="log-row__meta">
                  {device ? `${device.label} · ${device.floor}` : event.deviceId}
                  <span className={`severity-pill ${severityClass(event.severity)}`}>
                    {event.severity ? SEVERITY_LABEL[event.severity] : event.status}
                  </span>
                </span>
              </span>
              {event.severity === 1 && <WarningCircle size={15} className="log-row__flag" />}
            </button>
          );
        })}
        {!events.length && <div className="panel-empty">当前筛选下没有事件</div>}
      </div>
      <footer className="context-panel__footer">
        快照 10:30 · 选设备可在事件流中反查
      </footer>
    </aside>
  );
}
