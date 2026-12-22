import { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUUpLeft,
  Buildings,
  Crosshair,
  Elevator,
  Info,
  MapTrifold,
  NotePencil,
  Siren,
  WarningCircle,
  WifiHigh,
  WifiSlash,
  X
} from '@phosphor-icons/react';
import type { GeneratedFloor, ResolvedEntity } from '@/types';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { focusOriginLabel } from '@/lib/focus';
import { geometrySourceLabel } from '@/lib/provenance';
import { connectivityText, QUEUE_ALARM_NAMES, QUEUE_DEVICE_IDS, SEVERITY_LABEL, severityClass, severityText } from '@/lib/severity';
import { focusBounds, polygonAreaMeters } from '@/lib/twinGeometry';
import { SeverityGlyph } from '@/components/SeverityGlyph';
import { RescueFlow } from './RescueFlow';

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className={`stat${tone ? ` ${tone}` : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function SourceBlock({ floor }: { floor?: GeneratedFloor }) {
  if (!floor) {
    return (
      <section className="inspector-section">
        <div className="section-heading"><Info size={14} /> 数据来源</div>
        <div className="source-card source-card--missing">
          <strong>该楼层主场景几何尚未接入</strong>
          <p>设备与事件仍来自契约数据；已发布图档可在导入工作区查看。</p>
        </div>
      </section>
    );
  }
  const provenance = floor.provenance;
  return (
    <section className="inspector-section">
      <div className="section-heading"><Info size={14} /> 数据来源</div>
      <div className="source-card">
        <div className="source-card__top">
          <div>
            <span>几何来源</span>
            <strong>{provenance?.label ?? '本地近似重建'}</strong>
          </div>
          <div className="source-tags">
            <span className="source-tag--type">{geometrySourceLabel(provenance?.source ?? 'manual')}</span>
            <span>{provenance?.precision === 'approximate' ? '近似重建' : provenance?.precision ?? '近似'}</span>
            <span>{floor.coordinateSystem.metric.scaleKnown ? '比例已确认' : '比例未确认'}</span>
          </div>
        </div>
        <p>{provenance?.note ?? '该层由已有平面图层近似重建，不代表测绘或 CAD 精度。'}</p>
        {floor.alignment && floor.alignment.status !== 'needs_confirmation' && (
          <div className="alignment-ok">
            <span>对齐</span>
            <strong>
              {floor.alignment.status === 'aligned'
                ? '共用 1F 公共核 / 轴网 / 井道坐标'
                : '1F 源基准；2F 复用同一基准'}
            </strong>
          </div>
        )}
        {floor.alignment?.status === 'needs_confirmation' && (
          <div className="alignment-warning">
            <WarningCircle size={14} />
            <div>
              <strong>坐标需确认</strong>
              <span>{floor.alignment.note ?? '该层没有与 1F/2F 共享的公共核、轴网或井道参照，需在导入/发布前人工确认。'}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function DeviceStatus({ device, mapPublished }: { device: NonNullable<ResolvedEntity['device']>; mapPublished?: boolean }) {
  return (
    <div className="status-row">
      <span className={`status-pill ${severityClass(device.severity)}`}>
        <SeverityGlyph severity={device.severity} size={13} />
        {device.severity ? SEVERITY_LABEL[device.severity] : '正常'}
      </span>
      <span className={`status-pill ${device.connectivity === 'online' ? 'online' : 'offline'}`}>
        {device.connectivity === 'online' ? <WifiHigh size={13} /> : <WifiSlash size={13} />}
        {connectivityText(device.connectivity)}
      </span>
      {!(mapPublished ?? device.mapPublished) && <span className="status-pill neutral">地图未发布</span>}
    </div>
  );
}

function EntityNote({ entity }: { entity: ResolvedEntity }) {
  const key = entity.kind === 'event' ? entity.device?.id ?? entity.id : entity.id;
  const notes = useTwinStore((state) => state.notes);
  const setNote = useTwinStore((state) => state.setNote);
  const value = notes[key] ?? '';
  return (
    <section className="inspector-section inspector-note">
      <div className="section-heading"><NotePencil size={14} /> 值班备注</div>
      <textarea
        value={value}
        onChange={(event) => setNote(key, event.target.value)}
        placeholder="记录待核实事项；切换楼层、模式或平面/立体时保留。"
        rows={2}
        aria-label="值班备注"
      />
      <span className="inspector-note__hint">自动保存在本机，按实体保留</span>
    </section>
  );
}

function FloorInspector({ entity }: { entity: ResolvedEntity }) {
  const data = useTwinData();
  const registryFloor = data.registryFloorById.get(entity.floorId);
  const floor = data.floorById.get(entity.floorId);
  const { focusFloor, focusDevice } = useFocusActions();
  const floorDevices = data.devices.filter((device) => String(device.floor) === entity.floorId);
  const online = floorDevices.filter((device) => device.connectivity === 'online').length;
  const queueDevices = floorDevices.filter((device) => (QUEUE_DEVICE_IDS as readonly string[]).includes(device.id));
  const name = registryFloor?.name ?? floor?.name ?? '未命名楼层';
  const roomCount = floor?.spaces.length ?? 0;

  return (
    <>
      <div className="inspector-entity__title">
        <h1>{name}</h1>
        <button type="button" className="focus-button" onClick={() => focusFloor(entity.floorId, 'system')}>
          <Crosshair size={15} /> 聚焦楼层
        </button>
      </div>
      <div className="status-row">
        <span className="status-pill neutral">{entity.floorId}</span>
        <span className="status-pill neutral">
          {registryFloor?.published ? `地图 v${registryFloor.publishedVersion}` : '地图未发布'}
        </span>
        {Boolean(registryFloor?.draft) && <span className="status-pill neutral">存在草稿</span>}
      </div>
      <div className="stat-grid stat-grid--three">
        <Stat label="楼层设备" value={String(floorDevices.length)} />
        <Stat label="在线" value={`${online}/${floorDevices.length}`} tone={online < floorDevices.length ? 'warn' : 'good'} />
        <Stat label="当班告警" value={String(queueDevices.length)} tone={queueDevices.length ? 'danger' : 'good'} />
      </div>
      <section className="inspector-section">
        <div className="section-heading"><Buildings size={14} /> 楼层概况</div>
        <div className="detail-list">
          <div><span>楼栋</span><strong>云栖园区 / 12 号楼</strong></div>
          <div><span>空间</span><strong>{floor ? `${roomCount} 个已重建空间` : '地图尚未发布'}</strong></div>
          <div><span>图档版本</span><strong>{registryFloor?.published ? `v${registryFloor.publishedVersion} · ${registryFloor.published.sourceLabel}` : '—'}</strong></div>
        </div>
      </section>
      <section className="inspector-section">
        <div className="section-heading"><Elevator size={14} /> 本层设备 <em>{floorDevices.length}</em></div>
        <div className="event-mini-list">
          {floorDevices.map((device) => (
            <button
              key={device.id}
              type="button"
              className="event-mini-row event-mini-row--button"
              onClick={() => focusDevice(device.id, 'list')}
            >
              <span>{device.id}</span>
              <strong>{device.label} · {device.location}</strong>
              <em className={severityClass(device.severity)}>
                {device.severity ? QUEUE_ALARM_NAMES[device.severity] : device.connectivity === 'online' ? '在线' : '离线'}
              </em>
            </button>
          ))}
          {!floorDevices.length && <div className="panel-empty">该层暂无登记设备</div>}
        </div>
      </section>
      <SourceBlock floor={floor} />
    </>
  );
}

function DeviceInspector({ entity }: { entity: ResolvedEntity }) {
  const data = useTwinData();
  const { focusDevice } = useFocusActions();
  const device = entity.device!;
  const floor = data.floorById.get(String(device.floor));
  const events = useMemo(
    () => data.events.filter((event) => event.deviceId === device.id).sort((a, b) => b.time.localeCompare(a.time)),
    [data.events, device.id]
  );
  const linkedDoor = floor?.doors.find((door) => door.deviceId === device.id);
  const activeEvents = events.filter((event) => event.severity !== null);

  return (
    <>
      <div className="inspector-entity__title">
        <h1>{device.label}</h1>
        <button
          type="button"
          className="focus-button"
          onClick={() => focusDevice(device.id, 'system')}
          disabled={!floor}
          title={floor ? '重新聚焦到地图' : '该楼层地图未发布'}
        >
          <Crosshair size={15} /> 重新聚焦
        </button>
      </div>
      <div className="inspector-entity__meta">
        <span>设备编号</span>
        <code>{device.id}</code>
      </div>
      <DeviceStatus device={device} mapPublished={device.mapPublished || data.publishedFloorIds.has(entity.floorId)} />
      <RescueFlow device={device} events={events} />
      <div className="stat-grid stat-grid--three">
        <Stat label="运行方向" value={device.direction ?? '—'} />
        <Stat label="轿厢负载" value={device.loadKg === null ? '—' : `${device.loadKg} kg`} />
        <Stat label="所属楼层" value={device.floor} />
      </div>
      <section className="inspector-section">
        <div className="section-heading"><Buildings size={14} /> 位置</div>
        <div className="detail-list">
          <div><span>楼栋</span><strong>云栖园区 / 12 号楼</strong></div>
          <div><span>位置</span><strong>{device.location}</strong></div>
          <div><span>梯门关系</span><strong>{linkedDoor?.label ?? linkedDoor?.id ?? '未绑定门区'}</strong></div>
        </div>
      </section>
      <section className="inspector-section">
        <div className="section-heading"><Siren size={14} /> 最近事件 <em>{events.length}</em></div>
        <div className="event-mini-list">
          {events.slice(0, 4).map((event) => (
            <div key={event.key} className="event-mini-row">
              <span>{event.time}</span>
              <strong>{event.title}</strong>
              <em className={severityClass(event.severity)}>{event.severity ? SEVERITY_LABEL[event.severity] : event.status}</em>
            </div>
          ))}
          {!events.length && <div className="panel-empty">该设备暂无当班事件</div>}
        </div>
        {activeEvents.length > 0 && <div className="event-summary">{activeEvents.length} 条开放告警记录</div>}
      </section>
      <SourceBlock floor={floor} />
      <div className="inspector-note">
        双击地图中的设备或房间可直接聚焦；右侧内容随选择切换，地图不会重载。
      </div>
    </>
  );
}

function kindText(kind: string): string {
  switch (kind) {
    case 'corridor': return '走廊';
    case 'hall': return '候梯厅';
    case 'lobby': return '门厅';
    case 'room': return '房间';
    case 'stairwell': return '楼梯间';
    case 'service': return '设备间';
    default: return '空间';
  }
}

function SpaceInspector({ entity }: { entity: ResolvedEntity }) {
  const data = useTwinData();
  const { focusSpace } = useFocusActions();
  const floor = data.floorById.get(entity.floorId);
  const space = floor?.spaces.find((item) => item.id === entity.id);
  const area = floor && space ? polygonAreaMeters(floor, space.polygon) : 0;
  const bounds = entity && floor ? focusBounds(entity, floor) : null;
  const width = bounds ? bounds.maxX - bounds.minX : 0;
  const depth = bounds ? bounds.maxZ - bounds.minZ : 0;
  const devicesHere = data.devices.filter((device) => String(device.floor) === entity.floorId && device.location.includes(space?.label ?? '')).length;

  return (
    <>
      <div className="inspector-entity__title">
        <h1>{entity.label}</h1>
        <button type="button" className="focus-button" onClick={() => focusSpace(entity.id, 'system')} disabled={!floor}>
          <Crosshair size={15} /> 重新聚焦
        </button>
      </div>
      <div className="status-row">
        <span className="status-pill neutral">{kindText(space?.kind ?? '')}</span>
        <span className="status-pill neutral"><MapTrifold size={13} /> 近似边界</span>
      </div>
      <div className="stat-grid stat-grid--three">
        <Stat label="预估面积" value={`${area.toFixed(1)} m²`} />
        <Stat label="范围宽度" value={`${width.toFixed(1)} m`} />
        <Stat label="空间深度" value={`${depth.toFixed(1)} m`} />
      </div>
      <section className="inspector-section">
        <div className="section-heading"><Buildings size={14} /> 位置</div>
        <div className="detail-list">
          <div><span>楼层</span><strong>{entity.floorId}</strong></div>
          <div><span>空间类型</span><strong>{kindText(space?.kind ?? '')}</strong></div>
          <div><span>本层设备</span><strong>{data.devices.filter((device) => String(device.floor) === entity.floorId).length} 台</strong></div>
        </div>
        {devicesHere > 0 && <div className="event-summary">此位置附近有 {devicesHere} 台已登记设备</div>}
      </section>
      <SourceBlock floor={floor} />
      <div className="inspector-note">空间边界来自平面图层近似重建；面积与范围只用于演示估读。</div>
    </>
  );
}

function EventInspector({ entity }: { entity: ResolvedEntity }) {
  const { focusDevice } = useFocusActions();
  const data = useTwinData();
  const event = entity.event!;
  const device = entity.device;
  const events = useMemo(
    () => (device ? data.events.filter((row) => row.deviceId === device.id).sort((a, b) => b.time.localeCompare(a.time)) : []),
    [data.events, device]
  );
  return (
    <>
      <div className="inspector-entity__title">
        <h1>{event.title}</h1>
        <button type="button" className="focus-button" onClick={() => focusDevice(event.deviceId, 'system')}>
          <Crosshair size={15} /> 定位设备
        </button>
      </div>
      <div className="inspector-entity__meta">
        <span>事件编号</span>
        <code>{event.id}</code>
      </div>
      <div className="status-row">
        <span className={`status-pill ${severityClass(event.severity)}`}>{severityText(event.severity)}</span>
        <span className="status-pill neutral">{event.time}</span>
        <span className="status-pill neutral">{event.status}</span>
      </div>
      {device && <RescueFlow device={device} events={events} />}
      <section className="inspector-section">
        <div className="section-heading"><Elevator size={14} /> 关联设备</div>
        <div className="detail-list">
          <div><span>设备</span><strong>{device?.label ?? event.deviceId}</strong></div>
          <div><span>位置</span><strong>{device ? `${device.floor} · ${device.location}` : '—'}</strong></div>
          <div><span>设备编号</span><strong><code>{event.deviceId}</code></strong></div>
        </div>
      </section>
    </>
  );
}

function OverviewInspector() {
  const data = useTwinData();
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const mode = useTwinStore((state) => state.mode);
  const timePreset = useTwinStore((state) => state.timePreset);
  const { focusEvent } = useFocusActions();
  const floor = data.floorById.get(floorId);
  const scopeDevices = floorView === 'all'
    ? data.devices
    : data.devices.filter((device) => String(device.floor) === floorId);
  const online = scopeDevices.filter((device) => device.connectivity === 'online').length;
  const alarms = scopeDevices.filter((device) => (QUEUE_DEVICE_IDS as readonly string[]).includes(device.id)).length;
  const scopeEvents = data.events
    .filter((event) => floorView === 'all' || data.devices.some((device) => device.id === event.deviceId && String(device.floor) === floorId))
    .sort((a, b) => b.time.localeCompare(a.time));
  const title = floorView === 'all' ? '多层视图' : floor?.name ?? `${floorId} · 地图未发布`;
  const previewEvents = scopeEvents.slice(0, 3);

  return (
    <>
      <div className="inspector-entity__title">
        <h1>{title}</h1>
      </div>
      <div className="status-row">
        <span className="status-pill neutral">{mode === 'plan' ? '平面视图' : '立体视图'}</span>
        <span className="status-pill neutral">{timePreset === 'now' ? '当班' : timePreset === 'today' ? '今日' : '7 日'}</span>
        <span className="status-pill neutral">选中后打开详情</span>
      </div>
      <div className="stat-grid stat-grid--three">
        <Stat label="范围设备" value={String(scopeDevices.length)} />
        <Stat label="在线" value={`${online}/${scopeDevices.length}`} tone={online < scopeDevices.length ? 'warn' : 'good'} />
        <Stat label="开放告警" value={String(alarms)} tone={alarms > 0 ? 'danger' : 'good'} />
      </div>
      <section className="inspector-section">
        <div className="section-heading"><Siren size={14} /> 范围事件 <em>{scopeEvents.length}</em></div>
        <div className="event-mini-list">
          {previewEvents.map((event) => {
            const device = data.deviceById.get(event.deviceId);
            return (
              <button key={event.key} type="button" className="event-mini-row event-mini-row--button" onClick={() => focusEvent(event.key, 'analysis')}>
                <span>{event.time}</span>
                <strong>{event.title} · {device?.label ?? event.deviceId}</strong>
                <em className={severityClass(event.severity)}>{event.severity ? `等级 ${event.severity}` : '记录'}</em>
              </button>
            );
          })}
          {!previewEvents.length && <div className="panel-empty">当前范围暂无事件</div>}
        </div>
      </section>
      {floorView === 'all' ? (
        <section className="inspector-section">
          <div className="section-heading"><Info size={14} /> 数据来源</div>
          <div className="source-card">
            <div className="source-card__top">
              <div><span>几何来源</span><strong>Figma 1F / 2F 同源层</strong></div>
              <div className="source-tags"><span>近似重建</span><span>比例未确认</span></div>
            </div>
            <p>1F 使用平面图层近似重建；2F 复用 1F 室内几何并替换 2F 标签。多层堆叠用于展示，不代表测绘精度。</p>
          </div>
        </section>
      ) : (
        <SourceBlock floor={floor} />
      )}
      <div className="inspector-note">拖拽旋转 · 滚轮缩放 · 双击聚焦 · 点击房间或设备查看详情</div>
    </>
  );
}

export function Inspector() {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const focusSource = useTwinStore((state) => state.focusSource);
  const focusHistory = useTwinStore((state) => state.focusHistory);
  const clearSelection = useTwinStore((state) => state.clearSelection);
  const focusBack = useTwinStore((state) => state.focusBack);
  const entityIndex = useTwinStore((state) => state.entityIndex);
  const entity = selectedId ? entityIndex[selectedId] ?? data.entityById.get(selectedId) : null;
  const state = selectedId ? (entity ? entity.kind : 'missing') : 'overview';

  return (
    <aside
      className="inspector"
      data-inspector-state={state}
      data-selected-id={selectedId ?? ''}
      data-focus-source={focusSource}
      aria-label="检查器"
    >
      <header className="inspector__header">
        <div>
          <strong>{selectedId ? '实体详情' : '范围概览'}</strong>
          {selectedId && <span className="inspector__origin">来自 {focusOriginLabel(focusSource)}</span>}
        </div>
        <div className="inspector__actions">
          {focusHistory.length > 0 && (
            <button
              type="button"
              className="icon-button"
              onClick={() => focusBack()}
              aria-label="返回上一个聚焦上下文"
              title="返回上一个聚焦上下文"
            >
              <ArrowUUpLeft size={17} />
            </button>
          )}
          {selectedId && (
            <button type="button" className="icon-button" onClick={() => clearSelection()} aria-label="关闭检查器">
              <X size={17} />
            </button>
          )}
        </div>
      </header>
      <div className="inspector__scroll" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={selectedId ?? 'overview'}
            className="inspector__content"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {!selectedId && <OverviewInspector />}
            {selectedId && entity?.kind === 'device' && <DeviceInspector entity={entity} />}
            {selectedId && entity?.kind === 'space' && <SpaceInspector entity={entity} />}
            {selectedId && entity?.kind === 'event' && <EventInspector entity={entity} />}
            {selectedId && entity?.kind === 'floor' && <FloorInspector entity={entity} />}
            {selectedId && entity && <EntityNote entity={entity} />}
            {selectedId && !entity && (
              <div className="inspector-missing">
                <strong>未找到实体</strong>
                <p>当前链接中的实体不在当前数据源中。</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </aside>
  );
}
