import { useMemo } from 'react';
import { ArrowRight, Siren } from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useFocusActions } from '@/lib/useFocusActions';
import { useSelectedAlarmDevice } from '@/lib/useSelectedAlarmDevice';
import { QUEUE_ALARM_NAMES, QUEUE_DEVICE_IDS, SEVERITY_LABEL, SEVERITY_META } from '@/lib/severity';
import type { Severity } from '@/types';
import { SeverityGlyph } from '@/components/SeverityGlyph';

const LEVELS: Severity[] = [1, 2, 3, 4];

export function SeverityCommandBar() {
  const data = useTwinData();
  const { focusDevice } = useFocusActions();
  const activeAlarm = useSelectedAlarmDevice();
  const queue = useMemo(
    () => QUEUE_DEVICE_IDS
      .map((id) => data.deviceById.get(id))
      .filter((device): device is NonNullable<typeof device> => Boolean(device))
      .sort((a, b) => (a.severity ?? 9) - (b.severity ?? 9) || a.id.localeCompare(b.id)),
    [data.deviceById]
  );
  const levelDevice = (level: Severity) => queue.find((device) => device.severity === level);
  const topAlarm = queue[0];
  const activeSeverity = activeAlarm?.severity ?? null;

  return (
    <section className="severity-command" aria-label="当班四级告警与快速响应">
      <div className="severity-command__lead">
        <span className="severity-command__title"><Siren size={16} weight="fill" /> 告警响应</span>
        <span className="severity-command__sub">四级分级 · 演示响应口径</span>
      </div>
      <div className="severity-command__levels" role="group" aria-label="四级告警">
        {LEVELS.map((level) => {
          const device = levelDevice(level);
          const meta = SEVERITY_META[level];
          const count = queue.filter((item) => item.severity === level).length;
          const active = activeSeverity === level;
          return (
            <button
              key={level}
              type="button"
              className={`severity-command__level severity-${level}${active ? ' is-active' : ''}`}
              onClick={() => device && focusDevice(device.id, 'queue')}
              disabled={!device}
              aria-pressed={active}
              title={`${SEVERITY_LABEL[level]} · ${meta.notification} · ${meta.responseMode} · ${count} 条`}
              data-level={level}
            >
              <SeverityGlyph severity={level} size={19} />
              <span className="severity-command__level-copy">
                <strong>{SEVERITY_META[level].roman} {meta.meaning}</strong>
                <em>{meta.notificationShort}</em>
              </span>
              <b className="severity-command__count">{count}</b>
            </button>
          );
        })}
      </div>
      <div className={`severity-command__top${topAlarm?.severity ? ` severity-${topAlarm.severity}` : ''}`}>
        {topAlarm?.severity ? (
          <>
            <div className="severity-command__top-copy">
              <span>最高优先级</span>
              <strong>{SEVERITY_LABEL[topAlarm.severity]} · {topAlarm.label}</strong>
              <em>{QUEUE_ALARM_NAMES[topAlarm.severity]} · {topAlarm.location}</em>
            </div>
            <button
              type="button"
              className={`severity-command__cta severity-${topAlarm.severity}`}
              onClick={() => focusDevice(topAlarm.id, 'queue')}
            >
              定位并响应 <ArrowRight size={14} />
            </button>
          </>
        ) : (
          <div className="severity-command__empty">当班暂无开放告警</div>
        )}
      </div>
    </section>
  );
}
