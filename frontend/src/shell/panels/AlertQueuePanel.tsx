import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretLeft, CaretRight, Pause, Play, Siren } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { useSelectedAlarmDevice } from '@/lib/useSelectedAlarmDevice';
import { QUEUE_ALARM_NAMES, QUEUE_DEVICE_IDS, SEVERITY_LABEL, SEVERITY_META, SEVERITY_ROMAN } from '@/lib/severity';
import { SeverityGlyph } from '@/components/SeverityGlyph';

export function AlertQueuePanel() {
  const data = useTwinData();
  const selectedAlarm = useSelectedAlarmDevice();
  const { focusDevice } = useFocusActions();
  const [cycling, setCycling] = useState(false);
  const cursorRef = useRef(0);

  const queue = useMemo(
    () => QUEUE_DEVICE_IDS
      .map((id) => data.deviceById.get(id))
      .filter((device): device is NonNullable<typeof device> => Boolean(device))
      .sort((a, b) => (a.severity ?? 9) - (b.severity ?? 9) || a.id.localeCompare(b.id)),
    [data.deviceById]
  );
  const latestEventByDevice = useMemo(() => {
    const latest = new Map<string, string>();
    for (const event of data.events) {
      const previous = latest.get(event.deviceId);
      if (!previous || event.time > previous) latest.set(event.deviceId, event.time);
    }
    return latest;
  }, [data.events]);

  const cycleQueue = (direction: 1 | -1) => {
    if (!queue.length) return;
    const currentIndex = queue.findIndex((device) => device.id === selectedAlarm?.id);
    const baseIndex = currentIndex >= 0 ? currentIndex : cursorRef.current;
    const nextIndex = (baseIndex + direction + queue.length) % queue.length;
    cursorRef.current = nextIndex;
    focusDevice(queue[nextIndex].id, 'queue');
  };

  useEffect(() => {
    if (!cycling || !queue.length) return;
    const timer = window.setInterval(() => {
      const state = useTwinStore.getState();
      const currentIndex = queue.findIndex((device) => device.id === state.selectedId);
      const baseIndex = currentIndex >= 0 ? currentIndex : cursorRef.current;
      const nextIndex = (baseIndex + 1) % queue.length;
      cursorRef.current = nextIndex;
      focusDevice(queue[nextIndex].id, 'queue');
    }, 4200);
    return () => window.clearInterval(timer);
  }, [cycling, focusDevice, queue]);

  return (
    <aside className="context-panel alert-panel" data-panel="queue" aria-label="当班告警">
      <header className="context-panel__header">
        <div>
          <h2 className="alert-panel__title"><Siren size={16} weight="fill" /> 当班告警</h2>
        </div>
        <span className="count-badge" aria-label={`${queue.length} 条告警`}>{queue.length}</span>
      </header>
      <div className="context-panel__meta">按四级响应排序 · 点击定位并进入处置</div>
      <div className="alert-list">
        {queue.map((device) => {
          const active = selectedAlarm?.id === device.id;
          const latest = latestEventByDevice.get(device.id);
          return (
            <button
              key={device.id}
              type="button"
              className={`alert-item severity-border-${device.severity}${active ? ' is-active' : ''}`}
              onClick={() => focusDevice(device.id, 'queue')}
              aria-current={active ? 'true' : undefined}
              aria-label={`${SEVERITY_LABEL[device.severity!]} · ${device.label} · ${SEVERITY_META[device.severity!].responseMode}`}
            >
              <span className="alert-item__severity">
                <SeverityGlyph severity={device.severity!} size={18} />
                <b>{SEVERITY_ROMAN[device.severity!]}</b>
              </span>
              <span className="alert-item__body">
                <span className="alert-item__top">
                  <strong>{device.label}</strong>
                  <em>{device.floor}</em>
                  <span
                    className="alert-item__response"
                    title={`${SEVERITY_META[device.severity!].notification} · ${SEVERITY_META[device.severity!].guidance}`}
                  >
                    {SEVERITY_META[device.severity!].responseMode}
                  </span>
                </span>
                <span className="alert-item__location">{device.location}</span>
                <span className="alert-item__meta">
                  {QUEUE_ALARM_NAMES[device.severity!]}
                  {latest ? ` · 最近 ${latest}` : ''}
                </span>
              </span>
              <CaretRight size={14} className="alert-item__arrow" />
            </button>
          );
        })}
      </div>
      <footer className="context-panel__footer queue-footer">
        <div className="queue-cycle" role="group" aria-label="循环队列">
          <button type="button" className="queue-cycle__btn" onClick={() => cycleQueue(-1)} aria-label="上一条当班告警">
            <CaretLeft size={14} />
          </button>
          <button
            type="button"
            className={`queue-cycle__btn queue-cycle__play${cycling ? ' is-active' : ''}`}
            onClick={() => setCycling((value) => !value)}
            aria-label={cycling ? '暂停循环巡检' : '开始循环巡检'}
            aria-pressed={cycling}
            title={cycling ? '暂停循环巡检' : '每 4.2 秒轮转下一条当班告警'}
          >
            {cycling ? <Pause size={13} /> : <Play size={13} />}
            <span>{cycling ? '巡检中' : '循环巡检'}</span>
          </button>
          <button type="button" className="queue-cycle__btn" onClick={() => cycleQueue(1)} aria-label="下一条当班告警">
            <CaretRight size={14} />
          </button>
        </div>
        <span className="legend-inline"><i className="legend-dot legend-dot--alarm" /> 共 {queue.length} 条当班告警</span>
      </footer>
    </aside>
  );
}
