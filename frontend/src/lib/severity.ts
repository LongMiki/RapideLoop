import type { Severity } from '@/types';

export const SEVERITY_ROMAN: Record<Severity, string> = {
  1: 'Ⅰ',
  2: 'Ⅱ',
  3: 'Ⅲ',
  4: 'Ⅳ'
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  1: 'Ⅰ 级告警',
  2: 'Ⅱ 级告警',
  3: 'Ⅲ 级告警',
  4: 'Ⅳ 级告警'
};

export const SEVERITY_MEANING: Record<Severity, string> = {
  1: '紧急',
  2: '重要',
  3: '关注',
  4: '记录'
};

export type SeverityShape = 'diamond' | 'triangle' | 'square' | 'circle';

export interface SeverityMeta {
  roman: string;
  meaning: string;
  shape: SeverityShape;
  /** Primary operator action in the demo response model. */
  responseMode: string;
  /** How the alert should surface, aligned with the product design brief. */
  notification: string;
  notificationShort: string;
  flowTitle: string;
  routeLabel: string | null;
  /** Demo guidance, not a production SOP or a professional risk grade. */
  guidance: string;
}

export const SEVERITY_META: Record<Severity, SeverityMeta> = {
  1: {
    roman: 'Ⅰ',
    meaning: '紧急',
    shape: 'diamond',
    responseMode: '立即响应',
    notification: '强制提醒 · 关闭需二次确认',
    notificationShort: '强制提醒',
    flowTitle: '困人救援',
    routeLabel: '救援路线',
    guidance: '立即确认、上报值班长并派单；关闭前必须二次确认。'
  },
  2: {
    roman: 'Ⅱ',
    meaning: '重要',
    shape: 'triangle',
    responseMode: '当班核实',
    notification: '弹窗提醒 · 可收起',
    notificationShort: '弹窗提醒',
    flowTitle: '风险核实',
    routeLabel: '核实路线',
    guidance: '确认风险并派单核实；提醒可以直接收起，事件保持待处理。'
  },
  3: {
    roman: 'Ⅲ',
    meaning: '关注',
    shape: 'square',
    responseMode: '巡检跟进',
    notification: '应用内提示 · 不抢焦点',
    notificationShort: '应用内提示',
    flowTitle: '异常巡检',
    routeLabel: '巡检路线',
    guidance: '在应用内查看并安排巡检；不打断当前输入。'
  },
  4: {
    roman: 'Ⅳ',
    meaning: '记录',
    shape: 'circle',
    responseMode: '知悉记录',
    notification: '静默记录',
    notificationShort: '静默记录',
    flowTitle: '维保跟进',
    routeLabel: null,
    guidance: '记录并放入下一班次维保清单；不抢占当前操作。'
  }
};

export function severityClass(severity: Severity | null | undefined): string {
  return severity ? `severity-${severity}` : 'severity-none';
}

export function severityText(severity: Severity | null | undefined): string {
  return severity ? SEVERITY_LABEL[severity] : '无告警';
}

export function connectivityText(connectivity: 'online' | 'offline'): string {
  return connectivity === 'online' ? '在线' : '离线';
}

/**
 * The old demo's four station landmarks. They are intentionally fewer than
 * the seven devices that carry a severity in the contract: the queue is the
 * operations story, while the device directory reflects every asset state.
 */
export const QUEUE_DEVICE_IDS = ['EL-1203', 'EL-1207', 'EL-1201', 'EL-1206'] as const;
export const QUEUE_ALARM_NAMES: Record<Severity, string> = {
  1: '电梯困人',
  2: '夹人风险',
  3: '电源异常',
  4: '维保过期'
};
