import { useMemo } from 'react';
import { ClockCounterClockwise, Waveform } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore, type TimePreset } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { SEVERITY_LABEL } from '@/lib/severity';
import { SeverityGlyph } from '@/components/SeverityGlyph';
import type { Severity } from '@/types';

const PRESETS: Array<{ id: TimePreset; label: string }> = [
  { id: 'now', label: '当班' },
  { id: 'today', label: '今日' },
  { id: '7d', label: '7 日' }
];

const SEVERITY_COLORS: Record<Severity, string> = {
  1: '#A63252',
  2: '#865616',
  3: '#275995',
  4: '#215F50'
};

const LANES: Array<{ severity: Severity | null; label: string }> = [
  { severity: 1, label: 'Ⅰ' },
  { severity: 2, label: 'Ⅱ' },
  { severity: 3, label: 'Ⅲ' },
  { severity: 4, label: 'Ⅳ' },
  { severity: null, label: '记' }
];

function minutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function formatMinutes(value: number): string {
  const hour = Math.floor(value / 60);
  const minute = Math.round(value % 60);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function EventLanes({ start, end }: { start: number; end: number }) {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const { focusEvent } = useFocusActions();
  const span = Math.max(1, end - start);
  const laneEvents = LANES.map((lane) => ({
    lane,
    events: data.events
      .filter((event) => (lane.severity === null ? event.severity === null : event.severity === lane.severity))
      .filter((event) => {
        const time = minutes(event.time);
        return time >= start && time <= end;
      })
      .sort((a, b) => a.time.localeCompare(b.time))
  }));
  const ticks = [0, 1, 2, 3].map((index) => start + (span * index) / 3);

  return (
    <div className="event-lanes" role="group" aria-label="当班事件分布">
      <div className="event-lanes__body">
        {laneEvents.map(({ lane, events }) => (
          <div className="event-lane" key={lane.label}>
            <span
              className="event-lane__label"
              title={lane.severity ? SEVERITY_LABEL[lane.severity] : '记录'}
              aria-label={lane.severity ? SEVERITY_LABEL[lane.severity] : '记录'}
            >
              {lane.severity ? <SeverityGlyph severity={lane.severity} size={11} /> : '记'}
            </span>
            <div className="event-lane__track">
              {events.map((event) => {
                const device = data.deviceById.get(event.deviceId);
                const active = selectedId === `event:${event.key}` || selectedId === event.deviceId;
                const x = ((minutes(event.time) - start) / span) * 100;
                return (
                  <button
                    key={event.key}
                    type="button"
                    className={`event-dot${active ? ' is-active' : ''}${event.severity === 1 ? ' is-critical' : ''}`}
                    style={{ left: `${x}%`, background: event.severity ? SEVERITY_COLORS[event.severity] : '#8A93A7' }}
                    title={`${event.time} · ${event.title} · ${device?.label ?? event.deviceId} · ${event.status}`}
                    aria-label={`${event.time} ${event.title}，${device?.label ?? event.deviceId}`}
                    onClick={() => focusEvent(event.key, 'analysis')}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="event-axis">
        <span />
        <div>
          {ticks.map((tick) => <span key={tick}>{formatMinutes(tick)}</span>)}
        </div>
      </div>
    </div>
  );
}

function WeekLens() {
  const data = useTwinData();
  const analytics = data.contract.fixtures.analytics;
  const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const summary = useMemo(() => {
    const currentTotals = analytics.current.map((row) => row.reduce((sum, value) => sum + value, 0));
    const previousTotals = analytics.previous.map((row) => row.reduce((sum, value) => sum + value, 0));
    const max = Math.max(1, ...currentTotals, ...previousTotals);
    return {
      currentTotals,
      previousTotals,
      max,
      currentTotal: currentTotals.reduce((sum, value) => sum + value, 0),
      previousTotal: previousTotals.reduce((sum, value) => sum + value, 0)
    };
  }, [analytics]);
  const delta = summary.previousTotal
    ? Math.round(((summary.currentTotal - summary.previousTotal) / summary.previousTotal) * 100)
    : 0;

  return (
    <div className="week-lens">
      <div className="week-lens__bars">
        {summary.currentTotals.map((total, dayIndex) => (
          <div className="week-lens__day" key={days[dayIndex]} title={`${days[dayIndex]}：本周 ${total} / 上周 ${summary.previousTotals[dayIndex]}`}>
            <div className="week-lens__column">
              <div className="week-lens__ghost" style={{ height: `${Math.max(2, (summary.previousTotals[dayIndex] / summary.max) * 74)}px` }} />
              <div className="week-lens__current" style={{ height: `${Math.max(2, (total / summary.max) * 74)}px` }}>
                {analytics.current[dayIndex].map((value, index) => (
                  value > 0 ? <i key={index} style={{ height: `${(value / total) * 100}%`, background: SEVERITY_COLORS[(index + 1) as Severity] }} /> : null
                ))}
              </div>
            </div>
            <span>{days[dayIndex]}</span>
          </div>
        ))}
      </div>
      <div className="week-lens__summary">
        <div><span>本周</span><strong>{summary.currentTotal}</strong></div>
        <div><span>上周</span><strong>{summary.previousTotal}</strong></div>
        <div><span>变化</span><strong className={delta >= 0 ? 'is-up' : 'is-down'}>{delta > 0 ? '+' : ''}{delta}%</strong></div>
        <span className="week-lens__ghost-key"><i /> 浅色 = 上周</span>
      </div>
    </div>
  );
}

export function TimelineLens() {
  const data = useTwinData();
  const timePreset = useTwinStore((state) => state.timePreset);
  const setTimePreset = useTwinStore((state) => state.setTimePreset);
  const activeEvents = data.events.filter((event) => {
    if (timePreset === '7d') return true;
    const time = minutes(event.time);
    const start = timePreset === 'now' ? 9 * 60 : 8 * 60;
    const end = timePreset === 'now' ? 10 * 60 + 30 : 18 * 60;
    return time >= start && time <= end;
  });
  const rangeText = timePreset === 'now'
    ? '当班 09:00—10:30'
    : timePreset === 'today'
      ? '今日 08:00—18:00'
      : '最近 7 日';

  return (
    <section className="timeline-lens" aria-label="时间透镜">
      <header className="timeline-lens__header">
        <div>
          <strong className="timeline-lens__range"><Waveform size={13} /> {rangeText}</strong>
          <span className="timeline-lens__count">{timePreset === '7d' ? '按日聚合' : `${activeEvents.length} 条事件`}</span>
        </div>
        <div className="preset-switch" role="group" aria-label="时间范围">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={timePreset === preset.id ? 'is-active' : ''}
              aria-pressed={timePreset === preset.id}
              onClick={() => setTimePreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </header>
      <div className="timeline-lens__body">
        {timePreset === 'now' && <EventLanes start={9 * 60} end={10 * 60 + 30} />}
        {timePreset === 'today' && <EventLanes start={8 * 60} end={18 * 60} />}
        {timePreset === '7d' && <WeekLens />}
      </div>
      <div className="timeline-lens__hint">
        <ClockCounterClockwise size={12} />
        {timePreset === '7d' ? '按日聚合视图 · 切回当班可点击事件点定位设备' : '点击事件点定位设备，时间范围会写入 URL'}
      </div>
    </section>
  );
}
