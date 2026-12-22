export type DemoRole = 'viewer' | 'duty' | 'map-admin';

export type CapabilityId =
  | 'upload'
  | 'analyze'
  | 'editDraft'
  | 'submitApproval'
  | 'approve'
  | 'publish'
  | 'saveSettings'
  | 'drill'
  | 'admin';

export interface RoleProfile {
  id: DemoRole;
  label: string;
  actor: string;
  scope: string;
}

export const DEMO_ROLES: readonly DemoRole[] = ['viewer', 'duty', 'map-admin'];

export const ROLE_PROFILES: Record<DemoRole, RoleProfile> = {
  viewer: {
    id: 'viewer',
    label: '只读访客',
    actor: '林可',
    scope: '监控、设备、日志、分析 · 已发布图档 · 配置只读'
  },
  duty: {
    id: 'duty',
    label: '值班调度',
    actor: '许知夏',
    scope: '图档草稿与导入 · 配置保存 · 告警演练'
  },
  'map-admin': {
    id: 'map-admin',
    label: '地图管理员',
    actor: '周屿',
    scope: '全部页面 · 审批与发布 · 版本复核 · 配置审计'
  }
};

export const CAPABILITIES: ReadonlyArray<{ id: CapabilityId; label: string; short: string }> = [
  { id: 'upload', label: '上传图档', short: '上传' },
  { id: 'analyze', label: '解析分析', short: '分析' },
  { id: 'editDraft', label: '编辑草稿', short: '草稿' },
  { id: 'submitApproval', label: '提交审批', short: '提交' },
  { id: 'approve', label: '审批通过', short: '审批' },
  { id: 'publish', label: '发布地图', short: '发布' },
  { id: 'saveSettings', label: '保存配置', short: '配置' },
  { id: 'drill', label: '演练控制', short: '演练' },
  { id: 'admin', label: '管理后台', short: '管理' }
];

export const ROLE_CAPABILITIES: Record<DemoRole, Record<CapabilityId, boolean>> = {
  viewer: {
    upload: false, analyze: false, editDraft: false, submitApproval: false, approve: false,
    publish: false, saveSettings: false, drill: false, admin: false
  },
  duty: {
    upload: true, analyze: true, editDraft: true, submitApproval: true, approve: false,
    publish: false, saveSettings: true, drill: true, admin: false
  },
  'map-admin': {
    upload: true, analyze: true, editDraft: true, submitApproval: true, approve: true,
    publish: true, saveSettings: true, drill: true, admin: true
  }
};

export const DEFAULT_DEMO_ROLE: DemoRole = 'viewer';

export function roleProfile(role: DemoRole): RoleProfile {
  return ROLE_PROFILES[role] ?? ROLE_PROFILES.viewer;
}

export function can(role: DemoRole, capability: CapabilityId): boolean {
  return ROLE_CAPABILITIES[role][capability];
}

export function capabilityLabel(id: CapabilityId): string {
  return CAPABILITIES.find((item) => item.id === id)?.label ?? id;
}
