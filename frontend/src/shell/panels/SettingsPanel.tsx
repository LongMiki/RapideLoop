import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ClockCounterClockwise,
  GearSix,
  Play,
  Stop,
  UserCircle,
  WarningCircle
} from '@phosphor-icons/react';
import { useTwinStore } from '@/stores/useTwinStore';
import { ApiError, apiFetch } from '@/lib/api';
import { roleProfile } from '@/lib/roles';

interface SettingsConfig {
  defaultFloor: string;
  soundEnabled: boolean;
  reduceMotion: boolean;
  autoArchiveHours: number;
}

interface AuditEntry {
  id: string;
  at: string;
  action: string;
  actorName?: string;
  actorRoleLabel?: string;
  actor?: { name: string; roleLabel: string };
  parkName?: string;
  before: SettingsConfig;
  after: SettingsConfig;
  changedKeys: string[];
}

interface DrillState {
  active: boolean;
  mode: string;
  startedAt: string | null;
  stoppedAt: string | null;
  startedBy?: { name: string; roleLabel: string } | null;
  stoppedBy?: { name: string; roleLabel: string } | null;
}

interface SettingsPayload {
  park: { id: string; name: string };
  config: SettingsConfig;
  audit: AuditEntry[];
  drill: DrillState;
  actor: { role: string; name: string; roleLabel: string };
  permissions: { canEditSettings: boolean; canDrill: boolean; canViewAudit: boolean };
  changed?: boolean;
}

type ConfigKey = keyof SettingsConfig;

const GROUPS: Array<{ title: string; keys: ConfigKey[] }> = [
  { title: '显示与提示', keys: ['defaultFloor', 'soundEnabled'] },
  { title: '性能与归档', keys: ['reduceMotion', 'autoArchiveHours'] }
];

const FIELD_LABELS: Record<ConfigKey, string> = {
  defaultFloor: '默认楼层',
  soundEnabled: '声音提示',
  reduceMotion: '减少动态',
  autoArchiveHours: '自动归档'
};

function formatSettingValue(key: ConfigKey, value: unknown): string {
  if (key === 'defaultFloor') return String(value);
  if (key === 'soundEnabled' || key === 'reduceMotion') return value ? '开启' : '关闭';
  if (key === 'autoArchiveHours') return `${value} 小时`;
  return String(value);
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function FieldControl({
  field,
  value,
  onChange,
  disabled
}: {
  field: ConfigKey;
  value: SettingsConfig[ConfigKey];
  onChange: (value: SettingsConfig[ConfigKey]) => void;
  disabled: boolean;
}) {
  if (field === 'defaultFloor') {
    return (
      <select
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label="默认楼层"
      >
        {['1F', '2F', '3F', '4F'].map((floor) => <option key={floor} value={floor}>{floor}</option>)}
      </select>
    );
  }
  if (field === 'autoArchiveHours') {
    return (
      <select
        value={Number(value)}
        onChange={(event) => onChange(Number(event.target.value))}
        disabled={disabled}
        aria-label="自动归档小时"
      >
        {[6, 12, 24, 48, 72].map((hours) => <option key={hours} value={hours}>{hours} 小时</option>)}
      </select>
    );
  }
  return (
    <button
      type="button"
      className={`setting-toggle${value ? ' is-on' : ''}`}
      onClick={() => onChange(!value)}
      disabled={disabled}
      aria-pressed={Boolean(value)}
      aria-label={`${FIELD_LABELS[field]}${value ? '开启' : '关闭'}`}
    >
      <span><i /></span>
      {value ? '开启' : '关闭'}
    </button>
  );
}

export function SettingsPanel() {
  const role = useTwinStore((state) => state.role);
  const setRole = useTwinStore((state) => state.setRole);
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['rapideloop', 'settings', role] as const, [role]);
  const query = useQuery({
    queryKey,
    queryFn: () => apiFetch<SettingsPayload>('/api/settings', { role }),
    staleTime: 10_000,
    retry: 1
  });
  const [form, setForm] = useState<SettingsConfig | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const [drillError, setDrillError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (query.data) {
      setForm({ ...query.data.config });
      setSaveError(null);
      setDrillError(null);
    }
  }, [query.data]);

  useEffect(() => {
    setNotice(null);
    setSaveError(null);
    setDrillError(null);
  }, [role]);

  const changedKeys = useMemo<ConfigKey[]>(() => {
    if (!form || !query.data) return [];
    return (Object.keys(FIELD_LABELS) as ConfigKey[])
      .filter((key) => form[key] !== query.data.config[key]);
  }, [form, query.data]);

  const saveMutation = useMutation({
    mutationFn: (values: SettingsConfig) => apiFetch<SettingsPayload>('/api/settings', {
      role,
      method: 'PUT',
      body: { values },
      headers: { 'Idempotency-Key': crypto.randomUUID() }
    }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      setNotice(data.changed ? '配置已保存，变更前后已写入审计。' : '没有变更需要保存。');
      setSaveError(null);
    },
    onError: (error) => {
      setSaveError(error instanceof ApiError ? error : new ApiError('保存配置失败。', 0, 'SAVE_FAILED'));
      setNotice(null);
    }
  });

  const drillMutation = useMutation({
    mutationFn: (action: 'start' | 'stop') => apiFetch<{ drill: DrillState }>(`/api/drill/${action}`, {
      role,
      method: 'POST',
      body: {}
    }),
    onSuccess: (data) => {
      queryClient.setQueryData<SettingsPayload>(queryKey, (current) =>
        current ? { ...current, drill: data.drill } : current
      );
      setDrillError(null);
    },
    onError: (error) => {
      setDrillError(error instanceof ApiError ? error : new ApiError('演练状态更新失败。', 0, 'DRILL_FAILED'));
    }
  });

  const canEdit = Boolean(query.data?.permissions.canEditSettings);
  const canDrill = Boolean(query.data?.permissions.canDrill);
  const actor = query.data?.actor;
  const drill = query.data?.drill;

  return (
    <aside className="context-panel settings-panel" data-panel="settings" aria-label="运行设置">
      <header className="context-panel__header">
        <div>
          <span className="eyebrow"><GearSix size={13} /> 运行配置</span>
          <h2>服务端设置</h2>
        </div>
        <span className="settings-role-tag">{roleProfile(role).label}</span>
      </header>

      {query.isPending && (
        <div className="panel-skeleton" aria-label="正在读取设置"><i /><i /><i /></div>
      )}
      {query.isError && (
        <div className="panel-empty">
          设置读取失败
          <button type="button" className="panel-action" onClick={() => void query.refetch()}>重试</button>
        </div>
      )}

      {query.data && form && (
        <>
          <div className="settings-identity">
            <UserCircle size={28} />
            <div>
              <strong>{actor?.name} · {actor?.roleLabel}</strong>
              <span>{query.data.park.name} · {canEdit ? '可编辑配置' : '只读身份'}</span>
            </div>
          </div>

          {!canEdit && (
            <div className="permission-banner">
              <WarningCircle size={15} />
              <div>
                <strong>当前只读，配置不可保存</strong>
                <p>切换为值班调度或地图管理员后，写入请求才会通过服务端能力守卫。</p>
                <button type="button" className="panel-action panel-action--small" onClick={() => setRole('duty')}>
                  切换为值班调度
                </button>
              </div>
            </div>
          )}

          <fieldset className="settings-groups" disabled={!canEdit}>
            {GROUPS.map((group) => (
              <section key={group.title} className="settings-group">
                <div className="settings-group__head">{group.title}</div>
                {group.keys.map((key) => (
                  <div className="settings-row" key={key}>
                    <span>{FIELD_LABELS[key]}</span>
                    <div className="settings-row__control">
                      <FieldControl
                        field={key}
                        value={form[key]}
                        onChange={(value) => {
                          setForm({ ...form, [key]: value });
                          setSaveError(null);
                          setNotice(null);
                        }}
                        disabled={!canEdit}
                      />
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </fieldset>

          <section className="settings-section">
            <div className="settings-section-head">
              <span>变更前后</span>
              <em>{changedKeys.length ? `${changedKeys.length} 项` : '无'}</em>
            </div>
            {changedKeys.length ? (
              <div className="settings-diff">
                {changedKeys.map((key) => (
                  <div key={key} className="settings-diff__row">
                    <span>{FIELD_LABELS[key]}</span>
                    <strong>{formatSettingValue(key, query.data!.config[key])}</strong>
                    <ArrowRight size={12} />
                    <strong className="is-after">{formatSettingValue(key, form[key])}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="settings-unchanged">当前设置与服务端一致。</p>
            )}
            {notice && <div className="settings-notice">{notice}</div>}
            {saveError && (
              <div className="settings-error" role="alert">
                <strong>保存失败 · {saveError.code}</strong>
                <p>{saveError.message}</p>
              </div>
            )}
            {canEdit && (
              <div className="settings-actions">
                <button
                  type="button"
                  className="panel-action panel-action--small"
                  onClick={() => {
                    if (query.data) {
                      setForm({ ...query.data.config });
                      setSaveError(null);
                      setNotice(null);
                    }
                  }}
                  disabled={!changedKeys.length || saveMutation.isPending}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="panel-action panel-action--primary"
                  onClick={() => saveMutation.mutate(form)}
                  disabled={!changedKeys.length || saveMutation.isPending}
                >
                  {saveMutation.isPending ? '保存中…' : '保存配置'}
                </button>
              </div>
            )}
          </section>

          <section className="settings-section">
            <div className="settings-section-head">
              <span><Play size={12} /> 告警演练</span>
              <em className={drill?.active ? 'is-active' : ''}>{drill?.active ? '进行中' : '未开始'}</em>
            </div>
            <div className={`drill-card${drill?.active ? ' is-active' : ''}`}>
              <div className="drill-card__signal" aria-hidden="true"><i /><i /><i /><i /></div>
              <div className="drill-card__body">
                <strong>{drill?.active ? '四级提示演练进行中' : '四级提示待命'}</strong>
                <span>
                  {drill?.active
                    ? `开始于 ${formatTime(drill.startedAt)}${drill.startedBy ? ` · ${drill.startedBy.name}` : ''}`
                    : '演练独立于配置、审计与图档状态'}
                </span>
              </div>
              <button
                type="button"
                className="panel-action panel-action--small"
                onClick={() => drillMutation.mutate(drill?.active ? 'stop' : 'start')}
                disabled={!canDrill || drillMutation.isPending}
              >
                {drill?.active ? <Stop size={12} /> : <Play size={12} />}
                {drill?.active ? '结束演练' : '开始演练'}
              </button>
            </div>
            {drillError && (
              <div className="settings-error" role="alert">
                <strong>演练状态更新失败 · {drillError.code}</strong>
                <p>{drillError.message}</p>
              </div>
            )}
            {!canDrill && <p className="settings-unchanged">只读访客可查看演练，不能启动或结束。</p>}
          </section>

          <section className="settings-section settings-audit">
            <div className="settings-section-head">
              <span><ClockCounterClockwise size={12} /> 审计时间线</span>
              <em>{query.data.audit.length}</em>
            </div>
            <div className="audit-timeline">
              {query.data.audit.slice(0, 5).map((entry) => (
                <article key={entry.id} className="audit-entry">
                  <span className="audit-entry__rail" aria-hidden="true"><i /></span>
                  <div className="audit-entry__body">
                    <header>
                      <strong>{entry.actorName ?? entry.actor?.name ?? '系统'} · {entry.actorRoleLabel ?? entry.actor?.roleLabel ?? '系统'}</strong>
                      <em>{formatTime(entry.at)}</em>
                    </header>
                    <p>{entry.changedKeys.map((key) => FIELD_LABELS[key as ConfigKey] ?? key).join('、') || '配置变更'}</p>
                    <div className="audit-entry__diff">
                      {entry.changedKeys.map((key) => {
                        const typedKey = key as ConfigKey;
                        return (
                          <span key={key}>
                            {FIELD_LABELS[typedKey]}: {formatSettingValue(typedKey, entry.before[typedKey])}
                            <ArrowRight size={11} />
                            {formatSettingValue(typedKey, entry.after[typedKey])}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </article>
              ))}
              {!query.data.audit.length && <div className="panel-empty">尚无配置变更</div>}
            </div>
          </section>

          <div className="settings-note">
            配置写入与演练状态由 Node 服务校验身份、记录操作人，并返回可解释的失败结果。
          </div>
        </>
      )}
    </aside>
  );
}
