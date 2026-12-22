import { useEffect, useState } from 'react';
import {
  Check,
  Minus,
  ShieldCheck,
  WarningCircle
} from '@phosphor-icons/react';
import { useTwinStore } from '@/stores/useTwinStore';
import { ApiError, apiFetch } from '@/lib/api';
import {
  CAPABILITIES,
  DEMO_ROLES,
  ROLE_CAPABILITIES,
  roleProfile
} from '@/lib/roles';

type ProbeAction = 'publish' | 'saveSettings';

interface GuardResult {
  allowed: boolean;
  actionLabel: string;
  message: string;
  code?: string;
  actor?: string;
  roleLabel?: string;
  required?: string[];
  changed?: boolean;
}

interface SettingsSnapshot {
  config: Record<string, unknown>;
}

const ACTION_LABELS: Record<ProbeAction, string> = {
  publish: '发布地图',
  saveSettings: '保存配置'
};

export function PermissionsPanel() {
  const role = useTwinStore((state) => state.role);
  const setRole = useTwinStore((state) => state.setRole);
  const current = roleProfile(role);
  const [probeAction, setProbeAction] = useState<ProbeAction>('publish');
  const [probePending, setProbePending] = useState(false);
  const [result, setResult] = useState<GuardResult | null>(null);

  useEffect(() => {
    setResult(null);
  }, [role, probeAction]);

  const probe = async () => {
    setProbePending(true);
    setResult(null);
    try {
      if (probeAction === 'publish') {
        const data = await apiFetch<{
          allowed: boolean;
          currentActor: string;
          currentRoleLabel: string;
          changed: boolean;
        }>('/api/maps/12/3F/publish/check', { role, method: 'POST', body: {} });
        setResult({
          allowed: data.allowed,
          actionLabel: ACTION_LABELS.publish,
          message: '发布权限校验通过。本次只验证守卫，不执行发布。',
          actor: data.currentActor,
          roleLabel: data.currentRoleLabel,
          changed: data.changed
        });
      } else {
        const snapshot = await apiFetch<SettingsSnapshot>('/api/settings', { role });
        const data = await apiFetch<SettingsSnapshot & { changed?: boolean; actor?: { name: string; roleLabel: string } }>(
          '/api/settings',
          {
            role,
            method: 'PUT',
            body: { values: snapshot.config },
            headers: { 'Idempotency-Key': crypto.randomUUID() }
          }
        );
        setResult({
          allowed: true,
          actionLabel: ACTION_LABELS.saveSettings,
          message: data.changed
            ? '保存配置请求通过。'
            : '保存权限校验通过；本次写入值与当前值一致，服务端没有产生配置变更。',
          actor: data.actor?.name ?? current.actor,
          roleLabel: data.actor?.roleLabel ?? current.label,
          changed: Boolean(data.changed)
        });
      }
    } catch (error) {
      const apiError = error instanceof ApiError ? error : new ApiError('无法连接本地地图服务。', 0, 'SERVICE_UNAVAILABLE');
      const details = apiError.details ?? {};
      setResult({
        allowed: false,
        actionLabel: ACTION_LABELS[probeAction],
        message: apiError.message,
        code: apiError.code,
        actor: typeof details.currentActor === 'string' ? details.currentActor : current.actor,
        roleLabel: typeof details.currentRoleLabel === 'string' ? details.currentRoleLabel : current.label,
        required: Array.isArray(details.requiredRoles) ? details.requiredRoles.map(String) : undefined,
        changed: typeof details.changed === 'boolean' ? details.changed : false
      });
    } finally {
      setProbePending(false);
    }
  };

  return (
    <aside className="context-panel permissions-panel" data-panel="permissions" aria-label="角色与权限">
      <header className="context-panel__header">
        <div>
          <span className="eyebrow"><ShieldCheck size={13} /> 演示身份</span>
          <h2>角色与能力</h2>
        </div>
        <span className="settings-role-tag">{current.label}</span>
      </header>

      <div className="permission-current">
        <ShieldCheck size={18} />
        <div>
          <strong>{current.actor} · {current.label}</strong>
          <span>{current.scope}</span>
        </div>
      </div>

      <div className="role-cards" role="group" aria-label="切换演示身份">
        {DEMO_ROLES.map((roleId) => {
          const option = roleProfile(roleId);
          const active = roleId === role;
          return (
            <button
              key={roleId}
              type="button"
              className={`role-card${active ? ' is-current' : ''}`}
              onClick={() => setRole(roleId)}
              aria-pressed={active}
            >
              <strong>{option.label}</strong>
              <span>{option.actor}</span>
              <em>{active ? '当前身份' : '切换身份'}</em>
            </button>
          );
        })}
      </div>

      <div className="permission-matrix" role="table" aria-label="角色能力矩阵">
        <div className="permission-row permission-row--head" role="row">
          <span role="columnheader">能力</span>
          {DEMO_ROLES.map((roleId) => (
            <span
              role="columnheader"
              key={roleId}
              className={roleId === role ? 'is-current' : ''}
            >
              {roleProfile(roleId).label.slice(0, 2)}
            </span>
          ))}
        </div>
        {CAPABILITIES.map((capability) => (
          <div className="permission-row" role="row" key={capability.id}>
            <span role="cell">{capability.label}</span>
            {DEMO_ROLES.map((roleId) => {
              const allowed = ROLE_CAPABILITIES[roleId][capability.id];
              return (
                <span
                  role="cell"
                  key={roleId}
                  className={`${allowed ? 'is-granted' : 'is-denied'}${roleId === role ? ' is-current' : ''}`}
                  aria-label={`${roleProfile(roleId).label}：${allowed ? '允许' : '不允许'}${capability.label}`}
                >
                  {allowed
                    ? <Check size={14} weight="bold" aria-hidden="true" />
                    : <Minus size={14} aria-hidden="true" />}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      <section className="permissions-section">
        <div className="settings-section-head">
          <span>服务端拒绝可视化</span>
          <em>X-Demo-Role</em>
        </div>
        <p className="permissions-explain">
          以当前身份向真实 Node 服务发起一次只读/空操作守卫请求，查看状态码与错误详情，不改变业务数据。
        </p>
        <div className="permission-probe">
          <select
            value={probeAction}
            onChange={(event) => setProbeAction(event.target.value as ProbeAction)}
            aria-label="选择守卫动作"
          >
            <option value="publish">发布地图</option>
            <option value="saveSettings">保存配置</option>
          </select>
          <button
            type="button"
            className="panel-action panel-action--primary"
            onClick={() => void probe()}
            disabled={probePending}
          >
            {probePending ? '请求中…' : '验证服务端守卫'}
          </button>
        </div>
        {result && (
          <div
            className={`guard-result ${result.allowed ? 'is-allowed' : 'is-denied'}`}
            data-guard-result={result.allowed ? 'allowed' : 'denied'}
            data-guard-code={result.code ?? ''}
            role="status"
          >
            <header>
              {result.allowed ? <Check size={15} weight="bold" /> : <WarningCircle size={15} />}
              <strong>{result.allowed ? '允许' : '服务端拒绝'} · {result.actionLabel}</strong>
              <code>{result.code ?? (result.allowed ? '200' : '403')}</code>
            </header>
            <p>{result.message}</p>
            <dl>
              <div><dt>当前身份</dt><dd>{result.actor} · {result.roleLabel}</dd></div>
              {result.required?.length ? <div><dt>需要角色</dt><dd>{result.required.join(' / ')}</dd></div> : null}
              <div><dt>数据状态</dt><dd>{result.changed ? '有变更' : '未变更'}</dd></div>
            </dl>
          </div>
        )}
      </section>

      <footer className="context-panel__footer">能力口径与服务端 ROLE_CAPABILITIES 对齐；角色由请求头传递</footer>
    </aside>
  );
}
