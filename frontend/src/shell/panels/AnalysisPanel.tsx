import { useMemo, useRef, useState } from 'react';
import { ChartBar, FunnelSimple, HandGrabbing, TrendUp } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { formatMinutes, eventMatchesFilters, deviceMatchesFilters, timeToMinutes } from '@/lib/filters';
import { SEVERITY_LABEL, SEVERITY_MEANING, SEVERITY_ROMAN } from '@/lib/severity';
import type { Severity } from '@/types';
import { FilterSummary } from '../FilterSummary';

const DAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const SEVERITY_COLORS: Record<Severity, string> = {
  1: '#A63252',
  2: '#865616',
  3: '#275995',
  4: '#215F50'
};
const ALL_SEVERITIES: Severity[] = [1, 2, 3, 4];
const BRUSH_START = 9 * 60;
const BRUSH_END = 10 * 60 + 30;
const BIN_MINUTES = 5;
const BIN_COUNT = Math.round((BRUSH_END - BRUSH_START) / BIN_MINUTES);

function EventTimeBrush() {
  const data = useTwinData();
  const filters = useTwinStore((state) => state.filters);
  const setTimeWindow = useTwinStore((state) => state.setTimeWindow);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragRef = useRef<{ from: number; to: number } | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const baseFilters = useMemo(() => ({ ...filters, timeWindow: null }), [filters]);
  const bins = useMemo(() => {
    const counts = Array.from({ length: BIN_COUNT }, () => [0, 0, 0, 0, 0]);
    for (const event of data.events) {
      if (!eventMatchesFilters(event, data.deviceById.get(event.deviceId), baseFilters)) continue;
      const minute = timeToMinutes(event.time);
      if (minute < BRUSH_START || minute > BRUSH_END) continue;
      const index = Math.min(BIN_COUNT - 1, Math.floor((minute - BRUSH_START) / BIN_MINUTES));
      const slot = event.severity ? event.severity - 1 : 4;
      counts[index][slot] += 1;
    }
    return counts;
  }, [baseFilters, data.deviceById, data.events]);
  const max = Math.max(1, ...bins.map((bin) => bin.reduce((sum, value) => sum + value, 0)));
  const activeWindow = drag ?? filters.timeWindow;
  const paintWindow = activeWindow
    ? { from: Math.max(BRUSH_START, activeWindow.from), to: Math.min(BRUSH_END, activeWindow.to) }
    : null;

  const valueAt = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return BRUSH_START;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return BRUSH_START + ratio * (BRUSH_END - BRUSH_START);
  };

  const beginBrush = (event: React.PointerEvent<HTMLDivElement>) => {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const value = valueAt(event.clientX);
    const next = { from: value, to: value };
    dragRef.current = next;
    setDrag(next);
  };

  const moveBrush = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const next = { ...dragRef.current, to: valueAt(event.clientX) };
    dragRef.current = next;
    setDrag(next);
  };

  const endBrush = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = dragRef.current;
    if (!current) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    const from = Math.round(Math.min(current.from, current.to));
    const to = Math.round(Math.max(current.from, current.to));
    dragRef.current = null;
    setDrag(null);
    if (to - from < 3) {
      setTimeWindow(null);
      return;
    }
    setTimeWindow({ from: Math.max(BRUSH_START, from), to: Math.min(BRUSH_END, to) });
  };

  return (
    <div className="time-brush" aria-label="可刷选时段图表">
      <div className="time-brush__head">
        <span><HandGrabbing size={12} /> 当班事件时段</span>
        <em>{activeWindow ? `${formatMinutes(activeWindow.from)}–${formatMinutes(activeWindow.to)}` : '拖动刷选'}</em>
      </div>
      <div
        className="time-brush__track"
        ref={trackRef}
        role="slider"
        aria-label="刷选当班事件时段"
        aria-valuemin={BRUSH_START}
        aria-valuemax={BRUSH_END}
        aria-valuetext={activeWindow ? `${formatMinutes(activeWindow.from)} 到 ${formatMinutes(activeWindow.to)}` : '未选择时段'}
        tabIndex={0}
        onPointerDown={beginBrush}
        onPointerMove={moveBrush}
        onPointerUp={endBrush}
        onPointerCancel={endBrush}
        onDoubleClick={() => setTimeWindow(null)}
      >
        <svg viewBox="0 0 100 44" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="40" x2="100" y2="40" className="time-brush__baseline" />
          {bins.map((bin, binIndex) => {
            const x = (binIndex / BIN_COUNT) * 100 + 0.35;
            const width = 100 / BIN_COUNT - 0.7;
            let cursor = 40;
            return (
              <g key={binIndex}>
                {bin.map((count, severityIndex) => {
                  if (!count) return null;
                  const height = (count / max) * 32;
                  cursor -= height;
                  const fill = severityIndex === 4 ? '#8A93A7' : SEVERITY_COLORS[(severityIndex + 1) as Severity];
                  return <rect key={severityIndex} x={x} y={cursor} width={width} height={height} fill={fill} opacity="0.88" />;
                })}
              </g>
            );
          })}
          {paintWindow && (
            <rect
              className="time-brush__selection"
              x={((paintWindow.from - BRUSH_START) / (BRUSH_END - BRUSH_START)) * 100}
              y="0"
              width={Math.max(0.8, ((paintWindow.to - paintWindow.from) / (BRUSH_END - BRUSH_START)) * 100)}
              height="44"
            />
          )}
        </svg>
        <div className="time-brush__axis">
          <span>{formatMinutes(BRUSH_START)}</span>
          <span>{formatMinutes((BRUSH_START + BRUSH_END) / 2)}</span>
          <span>{formatMinutes(BRUSH_END)}</span>
        </div>
      </div>
      <p className="time-brush__hint">拖动选择时段，双击清除。时段与等级、楼层、设备共同作用于地图、事件流与设备列表。</p>
    </div>
  );
}

export function AnalysisPanel() {
  const data = useTwinData();
  const filters = useTwinStore((state) => state.filters);
  const timePreset = useTwinStore((state) => state.timePreset);
  const setTimePreset = useTwinStore((state) => state.setTimePreset);
  const toggleSeverityFilter = useTwinStore((state) => state.toggleSeverityFilter);
  const toggleFloorFilter = useTwinStore((state) => state.toggleFloorFilter);
  const setFloorFilters = useTwinStore((state) => state.setFloorFilters);
  const setDeviceFilter = useTwinStore((state) => state.setDeviceFilter);
  const clearFilters = useTwinStore((state) => state.clearFilters);
  const { focusDevice } = useFocusActions();
  const analytics = data.contract.fixtures.analytics;

  const floors = useMemo(
    () => [...data.registryFloorById.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [data.registryFloorById]
  );
  const matchedDevices = useMemo(
    () => data.devices.filter((device) => deviceMatchesFilters(device, filters, data.events)),
    [data.devices, data.events, filters]
  );
  const matchedEvents = useMemo(
    () => data.events.filter((event) => eventMatchesFilters(event, data.deviceById.get(event.deviceId), filters)),
    [data.deviceById, data.events, filters]
  );
  const matchedSeverityCounts = useMemo(() => {
    const counts: Record<Severity, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const event of matchedEvents) {
      if (event.severity) counts[event.severity] += 1;
    }
    return counts;
  }, [matchedEvents]);
  const activeSeverityIndexes = filters.severities.length ? filters.severities.map((severity) => severity - 1) : [0, 1, 2, 3];
  const summary = useMemo(() => {
    const rows = analytics.current.map((row) => activeSeverityIndexes.map((index) => row[index] ?? 0));
    const currentTotals = rows.map((row) => row.reduce((sum, value) => sum + value, 0));
    const previousTotals = analytics.previous.map((row) =>
      activeSeverityIndexes.reduce((sum, index) => sum + (row[index] ?? 0), 0)
    );
    const currentTotal = currentTotals.reduce((sum, value) => sum + value, 0);
    const previousTotal = previousTotals.reduce((sum, value) => sum + value, 0);
    return {
      rows,
      currentTotals,
      previousTotals,
      currentTotal,
      previousTotal,
      max: Math.max(1, ...currentTotals),
      delta: previousTotal ? Math.round(((currentTotal - previousTotal) / previousTotal) * 100) : 0
    };
  }, [activeSeverityIndexes, analytics]);

  const deviceValue = filters.deviceIds.length === 1 ? filters.deviceIds[0] : '';

  return (
    <aside className="context-panel analysis-panel" data-panel="analysis" aria-label="趋势分析">
      <header className="context-panel__header">
        <div>
          <span className="eyebrow"><ChartBar size={13} /> 7 日趋势</span>
          <h2>事件分析</h2>
        </div>
        <div className="context-panel__actions">
          <span className="count-badge" title="匹配事件数">{matchedEvents.length}</span>
        </div>
      </header>
      <div className="analysis-filter-group">
        <div className="analysis-filter-line">
          <span className="analysis-filter-label">等级</span>
          <div className="analysis-filter-chips" role="group" aria-label="等级筛选">
            {ALL_SEVERITIES.map((severity) => (
              <button
                key={severity}
                type="button"
                className={`severity-filter-chip${filters.severities.includes(severity) ? ' is-active' : ''}`}
                onClick={() => toggleSeverityFilter(severity)}
                aria-pressed={filters.severities.includes(severity)}
                title={SEVERITY_LABEL[severity]}
              >
                <i style={{ background: SEVERITY_COLORS[severity] }} />
                {SEVERITY_ROMAN[severity]}
              </button>
            ))}
          </div>
        </div>
        <div className="analysis-filter-line">
          <span className="analysis-filter-label">楼层</span>
          <div className="analysis-filter-chips" role="group" aria-label="楼层筛选">
            <button
              type="button"
              className={`severity-filter-chip${!filters.floors.length ? ' is-active' : ''}`}
              onClick={() => setFloorFilters([])}
            >
              全部
            </button>
            {floors.map((floorId) => (
              <button
                key={floorId}
                type="button"
                className={`severity-filter-chip${filters.floors.includes(floorId) ? ' is-active' : ''}`}
                onClick={() => toggleFloorFilter(floorId)}
                aria-pressed={filters.floors.includes(floorId)}
              >
                {floorId}
              </button>
            ))}
          </div>
        </div>
        <div className="analysis-filter-line">
          <span className="analysis-filter-label">设备</span>
          <select
            className="analysis-device-select"
            aria-label="设备筛选"
            value={deviceValue}
            onChange={(event) => setDeviceFilter(event.target.value ? [event.target.value] : [])}
          >
            <option value="">全部设备</option>
            {data.devices.map((device) => (
              <option key={device.id} value={device.id}>{device.id} · {device.label}</option>
            ))}
          </select>
        </div>
        <div className="analysis-filter-line">
          <span className="analysis-filter-label">时间</span>
          <div className="analysis-filter-chips" role="group" aria-label="时间范围">
            {(['now', 'today', '7d'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                className={`severity-filter-chip${timePreset === preset ? ' is-active' : ''}`}
                onClick={() => setTimePreset(preset)}
                aria-pressed={timePreset === preset}
              >
                {preset === 'now' ? '当班' : preset === 'today' ? '今日' : '7 日'}
              </button>
            ))}
            <button type="button" className="severity-filter-chip analysis-clear" onClick={clearFilters}>
              <FunnelSimple size={11} /> 清除
            </button>
          </div>
        </div>
      </div>
      <FilterSummary compact />

      <EventTimeBrush />

      <section className="analysis-section">
        <div className="analysis-section__head">
          <span><TrendUp size={13} /> 7 日事件分布</span>
          <em>{summary.currentTotal} / 上周 {summary.previousTotal}</em>
        </div>
        <div className="weekly-chart" aria-label="最近七日按等级的事件量">
          <div className="weekly-chart__bars">
            {summary.currentTotals.map((total, dayIndex) => (
              <div className="weekly-day" key={DAYS[dayIndex]} title={`${DAYS[dayIndex]}：${total} 条事件`}>
                <div className="weekly-bar" style={{ height: `${Math.max(3, (total / summary.max) * 96)}px` }}>
                  {summary.rows[dayIndex].map((value, severityIndex) => {
                    const rowValue = summary.rows[dayIndex][severityIndex];
                    const actualSeverity = (filters.severities.length
                      ? filters.severities[severityIndex]
                      : severityIndex + 1) as Severity;
                    return rowValue > 0 ? (
                      <i
                        key={severityIndex}
                        style={{ height: `${(value / total) * 100}%`, background: SEVERITY_COLORS[actualSeverity] }}
                      />
                    ) : null;
                  })}
                </div>
                <span>{DAYS[dayIndex].slice(1)}</span>
              </div>
            ))}
          </div>
          <div className="weekly-chart__axis">
            <span>峰值 {summary.max}</span>
            <span>按等级聚合</span>
          </div>
        </div>
        <div className="severity-breakdown">
          {ALL_SEVERITIES.map((severity) => (
            <div key={severity}>
              <span><i style={{ background: SEVERITY_COLORS[severity] }} />{SEVERITY_ROMAN[severity]} {SEVERITY_MEANING[severity]}</span>
              <strong>{matchedSeverityCounts[severity]}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="analysis-section analysis-matches">
        <div className="analysis-section__head">
          <span><ChartBar size={13} /> 地图联动</span>
          <em>{matchedDevices.length} 台设备</em>
        </div>
        <div className="analysis-matches__list">
          {matchedDevices.slice(0, 6).map((device) => (
            <button
              key={device.id}
              type="button"
              className="analysis-match"
              onClick={() => focusDevice(device.id, 'analysis')}
            >
              <span><strong>{device.id}</strong> · {device.label}</span>
              <em>{device.floor}</em>
            </button>
          ))}
          {!matchedDevices.length && <div className="panel-empty">当前筛选下没有匹配设备</div>}
          {matchedDevices.length > 6 && <span className="analysis-more">其余 {matchedDevices.length - 6} 台已在地图中高亮</span>}
        </div>
      </section>

      <button type="button" className="panel-action" onClick={() => setTimePreset('7d')}>
        在时间透镜中查看 7 日
      </button>
      <footer className="context-panel__footer">筛选同步到地图、设备列表与事件流；时间预设同时驱动时间透镜与 URL</footer>
    </aside>
  );
}
