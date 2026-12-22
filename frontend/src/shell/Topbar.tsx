import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import {
  Bell,
  Buildings,
  CaretDown,
  Check,
  MagnifyingGlass,
  Moon,
  ShieldCheck,
  StackSimple,
  Sun,
  UserCircle
} from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { DEMO_ROLES, roleProfile } from '@/lib/roles';
import { QUEUE_ALARM_NAMES, QUEUE_DEVICE_IDS } from '@/lib/severity';
import { routeMeta } from './navigation';

export function Topbar() {
  const data = useTwinData();
  const location = useLocation();
  const meta = routeMeta(location.pathname);
  const setSearchOpen = useTwinStore((state) => state.setSearchOpen);
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const setFloor = useTwinStore((state) => state.setFloor);
  const setFloorView = useTwinStore((state) => state.setFloorView);
  const role = useTwinStore((state) => state.role);
  const setRole = useTwinStore((state) => state.setRole);
  const theme = useTwinStore((state) => state.theme);
  const setTheme = useTwinStore((state) => state.setTheme);
  const { focusDevice } = useFocusActions();
  const [scopeOpen, setScopeOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const profile = roleProfile(role);
  const floors = useMemo(() => {
    const building = data.registry.buildings.find((item) => item.id === '12') ?? data.registry.buildings[0];
    return building ? [...building.floors].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })) : [];
  }, [data.registry.buildings]);
  const topAlarm = useMemo(
    () => QUEUE_DEVICE_IDS
      .map((id) => data.deviceById.get(id))
      .filter((device): device is NonNullable<typeof device> => Boolean(device))
      .sort((a, b) => (a.severity ?? 9) - (b.severity ?? 9) || a.id.localeCompare(b.id))[0],
    [data.deviceById]
  );
  const alarmCount = QUEUE_DEVICE_IDS.filter((id) => data.deviceById.has(id)).length;
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const importMode = location.pathname === '/import';

  return (
    <header className="topbar">
      <div className="topbar__title">
        <span className="topbar__eyebrow">{meta.eyebrow}</span>
        <h1>{meta.title}</h1>
      </div>
      {!importMode && (
        <button type="button" className="command-trigger" onClick={() => setSearchOpen(true)} aria-label="搜索与快捷操作">
          <MagnifyingGlass size={18} />
          <span>搜索设备、事件、空间…</span>
          <kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
      )}
      <div className="topbar__tools">
        {!importMode && (
          <>
            <Popover.Root open={scopeOpen} onOpenChange={setScopeOpen}>
          <Popover.Trigger asChild>
            <button type="button" className="scope-chip" aria-label="地图范围">
              <Buildings size={17} />
              <span>12 号楼</span>
              <em>{floorView === 'all' ? '全部楼层' : floorId}</em>
              <CaretDown size={13} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="scope-popover" align="end" sideOffset={10} collisionPadding={12}>
              <div className="scope-popover__head">
                <span className="eyebrow">当前范围</span>
                <strong>云栖园区 · 12 号楼</strong>
                <p>室内数字孪生 · 1F / 2F</p>
              </div>
              <div className="scope-floor-grid">
                <button
                  type="button"
                  className={floorView === 'all' ? 'is-active' : ''}
                  onClick={() => {
                    setFloorView('all');
                    setScopeOpen(false);
                  }}
                >
                  <StackSimple size={15} /> 全部
                </button>
                {floors.map((floor) => (
                  <button
                    key={floor.id}
                    type="button"
                    className={floorView === 'single' && floorId === floor.id ? 'is-active' : ''}
                    onClick={() => {
                      setFloor(floor.id, { preserveSelection: true });
                      setScopeOpen(false);
                    }}
                  >
                    {floor.id}
                    {!floor.published && <i aria-hidden="true" />}
                  </button>
                ))}
              </div>
              <p className="scope-popover__note">1F / 2F 为 Figma 平面近似重建；3F / 4F 主场景尚未接入。</p>
              <Popover.Arrow className="popover-arrow" />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <button
          type="button"
          className="topbar-icon"
          onClick={() => topAlarm && focusDevice(topAlarm.id, 'system')}
          title={topAlarm?.severity ? `当班 ${alarmCount} 条告警 · ${QUEUE_ALARM_NAMES[topAlarm.severity]} · 定位最高等级` : '当班无开放告警'}
          aria-label={`当班告警 ${alarmCount} 条`}
        >
          <Bell size={18} />
          {alarmCount > 0 && <span className="bell-badge">{alarmCount}</span>}
        </button>
          </>
        )}
        <button
          type="button"
          className="topbar-icon"
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          aria-label={theme === 'light' ? '切换到深色主题' : '切换到浅色主题'}
          title={theme === 'light' ? '切换到深色主题' : '切换到浅色主题'}
        >
          {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
        </button>
        <Popover.Root open={roleOpen} onOpenChange={setRoleOpen}>
          <Popover.Trigger asChild>
            <button type="button" className="account-chip" aria-label={`演示身份：${profile.actor} · ${profile.label}`}>
              <span className="account-chip__avatar"><UserCircle size={24} /></span>
              <span className="account-chip__body">
                <strong>{profile.actor}</strong>
                <em>{profile.label}</em>
              </span>
              <CaretDown size={13} />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="role-popover" align="end" sideOffset={10} collisionPadding={12}>
              <div className="role-popover__head">
                <span className="eyebrow">演示身份</span>
                <strong>能力由服务端再次校验</strong>
                <p>切换身份后，设置、演练、图档导入和发布权限会即时变化；只读访客的修改请求会收到 403。</p>
              </div>
              <div className="role-options" role="group" aria-label="选择演示身份">
                {DEMO_ROLES.map((roleId) => {
                  const option = roleProfile(roleId);
                  const active = roleId === role;
                  return (
                    <button
                      key={roleId}
                      type="button"
                      className={`role-option${active ? ' is-active' : ''}`}
                      onClick={() => {
                        setRole(roleId);
                        setRoleOpen(false);
                      }}
                      aria-pressed={active}
                    >
                      <span className="role-option__check">{active ? <Check size={14} weight="bold" /> : null}</span>
                      <span className="role-option__body">
                        <span><strong>{option.label}</strong><em>{option.actor}</em></span>
                        <small>{option.scope}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
              <Link
                to={{ pathname: '/permissions', search: location.search }}
                className="role-popover__link"
                onClick={() => setRoleOpen(false)}
              >
                <ShieldCheck size={15} /> 查看权限矩阵与拒绝模拟
              </Link>
              <Popover.Arrow className="popover-arrow" />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </header>
  );
}
