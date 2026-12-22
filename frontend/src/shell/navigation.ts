export type NavIcon = 'monitor' | 'devices' | 'logs' | 'analysis' | 'import' | 'permissions' | 'settings';

export interface NavItem {
  path: string;
  label: string;
  icon: NavIcon;
  title: string;
  eyebrow: string;
  description: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    path: '/monitor',
    label: '总览',
    icon: 'monitor',
    title: '中央客梯区',
    eyebrow: '云栖园区 / 12 号楼',
    description: '室内数字孪生 · 1F / 2F 近似重建'
  },
  {
    path: '/devices',
    label: '设备',
    icon: 'devices',
    title: '设备索引',
    eyebrow: '12 号楼 · 设备目录',
    description: '16 台电梯设备，点击任意条目在地图上定位'
  },
  {
    path: '/logs',
    label: '事件',
    icon: 'logs',
    title: '事件记录',
    eyebrow: '当班 · 09:15—10:24',
    description: '从事件回溯设备与楼层位置'
  },
  {
    path: '/analysis',
    label: '分析',
    icon: 'analysis',
    title: '趋势分析',
    eyebrow: '最近 7 日 · 四级事件',
    description: '用时间透镜观察事件分布'
  },
  {
    path: '/import',
    label: '导入',
    icon: 'import',
    title: '地图导入',
    eyebrow: '12 号楼 · 图档工作区',
    description: '原图、候选实体、三维预览与检查器同屏校对'
  },
  {
    path: '/permissions',
    label: '权限',
    icon: 'permissions',
    title: '角色与权限',
    eyebrow: '演示身份',
    description: '三类本地演示角色的能力边界'
  },
  {
    path: '/settings',
    label: '设置',
    icon: 'settings',
    title: '运行设置',
    eyebrow: '服务端配置与审计',
    description: '服务端配置、审计与告警演练'
  }
];

/** Map-state URL sync routes. The import workspace has its own local target and workflow state. */
export const APP_ROUTES = NAV_ITEMS.filter((item) => item.path !== '/import').map((item) => item.path);

export function routeMeta(pathname: string): NavItem {
  return NAV_ITEMS.find((item) => item.path === pathname) ?? NAV_ITEMS[0];
}
