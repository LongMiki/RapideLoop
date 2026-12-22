import type { DeviceFixture, EventRow, Severity } from '@/types';
import { SEVERITY_META } from './severity';

export type ResponseStageState = 'done' | 'current' | 'pending';

export interface ResponseStage {
  id: string;
  label: string;
  action: string;
  state: ResponseStageState;
  evidence?: EventRow;
}

export interface ResponseFlow {
  severity: Severity;
  title: string;
  routeLabel: string | null;
  stages: ResponseStage[];
  doneCount: number;
  currentStage: ResponseStage | null;
  nextAction: string;
  followUp: EventRow | null;
}

interface StageDefinition {
  id: string;
  label: string;
  action: string;
  matchTitles: string[];
}

/**
 * The four levels do not share one generic progress bar. Each level has its
 * own response path; all paths are readable from the frozen event rows and
 * are labelled as demo guidance rather than a production SOP.
 */
const FLOW_DEFINITIONS: Record<Severity, StageDefinition[]> = {
  1: [
    { id: 'alert', label: '告警确认', action: '确认告警并上报值班长', matchTitles: ['困人告警'] },
    { id: 'dispatch', label: '记录派单', action: '等待明确接单或改派', matchTitles: ['记录派单'] },
    { id: 'accept', label: '明确接单', action: '跟踪处置人员到场', matchTitles: ['明确接单'] },
    { id: 'arrive', label: '到场反馈', action: '核验人员确认与现场结果', matchTitles: ['人员确认', '到场'] },
    { id: 'verify', label: '核验闭环', action: '核验人员结果并登记后续接管', matchTitles: ['核验', '闭环'] }
  ],
  2: [
    { id: 'risk', label: '风险记录', action: '通知值班长并派单核实', matchTitles: ['风险记录'] },
    { id: 'verify', label: '现场核实', action: '确认现场风险与人员影响', matchTitles: ['核实', '到场'] },
    { id: 'clear', label: '风险解除', action: '记录核实结论并关闭风险', matchTitles: ['解除', '闭环'] }
  ],
  3: [
    { id: 'found', label: '异常发现', action: '安排巡检复核', matchTitles: ['电源异常', '门区异常', '监测异常'] },
    { id: 'inspect', label: '巡检复核', action: '确认异常是否持续', matchTitles: ['巡检', '复核'] },
    { id: 'close', label: '记录闭环', action: '记录结论并保留处置依据', matchTitles: ['记录闭环', '归档'] }
  ],
  4: [
    { id: 'notice', label: '维保提示', action: '排入下一班次维保清单', matchTitles: ['维保到期', '维保提醒'] },
    { id: 'plan', label: '安排维保', action: '确认维保安排与责任人', matchTitles: ['安排维保'] },
    { id: 'done', label: '完成确认', action: '核对维保记录', matchTitles: ['维保完成', '完成确认'] }
  ]
};

export function buildResponseFlow(device: DeviceFixture, events: EventRow[]): ResponseFlow | null {
  if (!device.severity) return null;
  const severity = device.severity;
  const meta = SEVERITY_META[severity];
  const ordered = events
    .filter((event) => event.deviceId === device.id)
    .sort((a, b) => a.time.localeCompare(b.time));
  const definitions = FLOW_DEFINITIONS[severity];
  const stages: ResponseStage[] = definitions.map((definition) => {
    const evidence = ordered.find((event) => definition.matchTitles.some((title) => event.title.includes(title)));
    return {
      id: definition.id,
      label: definition.label,
      action: definition.action,
      state: evidence ? 'done' : 'pending',
      evidence
    };
  });
  const currentIndex = stages.findIndex((stage) => stage.state === 'pending');
  if (currentIndex >= 0) stages[currentIndex].state = 'current';
  const currentStage = currentIndex >= 0 ? stages[currentIndex] : null;
  const followUp = severity === 1
    ? [...ordered].reverse().find((event) => event.title.includes('设备接管') || event.status === '已归档') ?? null
    : null;
  return {
    severity,
    title: meta.flowTitle,
    routeLabel: meta.routeLabel,
    stages,
    doneCount: stages.filter((stage) => stage.state === 'done').length,
    currentStage,
    nextAction: currentStage?.action ?? '演示流程已完成，等待后续接管或归档',
    followUp
  };
}
