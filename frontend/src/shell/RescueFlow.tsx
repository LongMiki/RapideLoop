import { useMemo } from 'react';
import { CheckCircle, Circle, MapPin, Path } from '@phosphor-icons/react';
import type { DeviceFixture, EventRow } from '@/types';
import { useTwinData } from '@/data/DataProvider';
import { buildResponseFlow } from '@/lib/response';
import { buildRescueRoute } from '@/lib/rescueRoute';
import { SEVERITY_META } from '@/lib/severity';
import { SeverityGlyph } from '@/components/SeverityGlyph';

export function RescueFlow({ device, events }: { device: DeviceFixture; events: EventRow[] }) {
  const data = useTwinData();
  const flow = useMemo(() => buildResponseFlow(device, events), [device, events]);
  const route = useMemo(() => {
    if (!device.severity) return null;
    const floor = data.floorById.get(String(device.floor));
    const placement = data.devicePlacementById.get(device.id);
    return floor && placement ? buildRescueRoute(floor, device, placement) : null;
  }, [data.devicePlacementById, data.floorById, device]);
  if (!flow || !device.severity) return null;
  const meta = SEVERITY_META[flow.severity];
  return (
    <section
      className={`inspector-section rescue-flow severity-${flow.severity}`}
      data-rescue-flow={flow.title}
      aria-label={`${meta.flowTitle}演示处置流程`}
    >
      <div className="section-heading rescue-flow__heading">
        <Path size={14} weight="bold" /> {flow.title}
        <em>{flow.doneCount}/{flow.stages.length}</em>
      </div>
      <div className="rescue-flow__mode">
        <SeverityGlyph severity={flow.severity} size={18} />
        <div>
          <strong>{meta.responseMode}</strong>
          <span>{meta.notification}</span>
        </div>
      </div>
      <ol className="rescue-steps">
        {flow.stages.map((stage, index) => {
          const done = stage.state === 'done';
          const current = stage.state === 'current';
          return (
            <li key={stage.id} className={`rescue-step is-${stage.state}`} data-rescue-step={stage.id}>
              <span className="rescue-step__mark" aria-hidden="true">
                {done ? <CheckCircle size={15} weight="fill" /> : <Circle size={15} weight={current ? 'fill' : 'regular'} />}
              </span>
              <span className="rescue-step__body">
                <span className="rescue-step__title">
                  <strong>{stage.label}</strong>
                  {current && <em>当前</em>}
                </span>
                <span className="rescue-step__detail">
                  {stage.evidence
                    ? `${stage.evidence.time} · ${stage.evidence.title} · ${stage.evidence.status}`
                    : current ? stage.action : `等待第 ${index + 1} 步完成`}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="rescue-flow__next">
        <span>下一步</span>
        <strong>{flow.nextAction}</strong>
      </div>
      {flow.followUp && (
        <div className="rescue-flow__followup">
          <span>后续接管</span>
          <strong>{flow.followUp.time} · {flow.followUp.title} · {flow.followUp.status}</strong>
        </div>
      )}
      {route && (
        <div className="rescue-flow__route">
          <MapPin size={14} weight="fill" />
          <span>{route.label} · {route.summary}</span>
          <em>示意路线 · ETA 待核验</em>
        </div>
      )}
      <p className="rescue-flow__note">演示响应口径：阶段来自冻结事件；不代替真实派单、人员核验或现场判断。</p>
    </section>
  );
}
