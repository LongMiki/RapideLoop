import {
  ArrowCounterClockwise,
  ArrowUp,
  ArrowsOutSimple,
  Cube,
  FunnelSimple,
  MapTrifold,
  StackSimple,
  X
} from '@phosphor-icons/react';
import * as Popover from '@radix-ui/react-popover';
import * as Tooltip from '@radix-ui/react-tooltip';
import { LAYER_CONTRACT } from '@contracts';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { activeFilterCount, activeFilterSummary } from '@/lib/filters';
import { geometrySourceLabel } from '@/lib/provenance';

function Hint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tooltip-content" sideOffset={8} collisionPadding={8}>
          {label}
          <Tooltip.Arrow className="tooltip-arrow" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function FloorRail() {
  const data = useTwinData();
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const setFloor = useTwinStore((state) => state.setFloor);
  const setFloorView = useTwinStore((state) => state.setFloorView);
  const building = data.registry.buildings.find((item) => item.id === '12') ?? data.registry.buildings[0];
  const floors = building
    ? [...building.floors].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
    : [];

  return (
    <div className="floor-rail" aria-label="楼层范围">
      <Hint label="全部楼层 · 立体堆叠">
        <button
          type="button"
          className={`floor-button floor-button--all${floorView === 'all' ? ' is-active' : ''}`}
          aria-pressed={floorView === 'all'}
          onClick={() => setFloorView('all')}
        >
          <StackSimple size={18} weight={floorView === 'all' ? 'fill' : 'regular'} />
          <span>全部</span>
        </button>
      </Hint>
      {floors.map((floor) => {
        const active = floorView === 'single' && floorId === floor.id;
        const published = Boolean(floor.published);
        const hasMainScene = data.floorById.has(floor.id);
        return (
          <Hint
            key={floor.id}
            label={hasMainScene
              ? `查看 ${floor.id}`
              : published
                ? `${floor.id} 主场景尚未接入`
                : `${floor.id} 地图尚未发布`}
          >
            <button
              type="button"
              className={`floor-button${active ? ' is-active' : ''}${hasMainScene ? '' : ' is-unpublished'}`}
              aria-pressed={active}
              onClick={() => setFloor(floor.id, { preserveSelection: true })}
            >
              <span>{floor.id}</span>
              {!hasMainScene && <i aria-hidden="true" />}
            </button>
          </Hint>
        );
      })}
    </div>
  );
}

export function ModeSwitch() {
  const mode = useTwinStore((state) => state.mode);
  const setMode = useTwinStore((state) => state.setMode);
  return (
    <div className="mode-switch" role="group" aria-label="地图视图">
      <button
        type="button"
        className={mode === 'plan' ? 'is-active' : ''}
        aria-pressed={mode === 'plan'}
        onClick={() => setMode('plan')}
        title="平面视图 · 近正俯视（窄视场）"
      >
        <MapTrifold size={17} weight={mode === 'plan' ? 'fill' : 'regular'} />
        <span>平面</span>
      </button>
      <button
        type="button"
        className={mode === '3d' ? 'is-active' : ''}
        aria-pressed={mode === '3d'}
        onClick={() => setMode('3d')}
        title="立体视图 · 透视与墙体拉伸"
      >
        <Cube size={17} weight={mode === '3d' ? 'fill' : 'regular'} />
        <span>立体</span>
      </button>
    </div>
  );
}

export function LayerPopoverButton() {
  const layers = useTwinStore((state) => state.layers);
  const toggleLayer = useTwinStore((state) => state.toggleLayer);
  const visibleCount = LAYER_CONTRACT.filter((layer) => layers[layer.id]).length;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="map-tool-button map-tool-button--layers" aria-label="图层">
          <StackSimple size={18} />
          <span>图层</span>
          <em>{visibleCount}</em>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="layer-popover" align="start" side="top" sideOffset={10} collisionPadding={12}>
          <div className="layer-popover__head">
            <strong>图层</strong>
            <span>{visibleCount} / {LAYER_CONTRACT.length} 可见</span>
          </div>
          <div className="layer-list">
            {LAYER_CONTRACT.map((layer) => (
              <button
                key={layer.id}
                type="button"
                role="switch"
                aria-checked={layers[layer.id]}
                className={`layer-row${layers[layer.id] ? ' is-on' : ''}`}
                onClick={() => toggleLayer(layer.id)}
              >
                <span>{layer.label}</span>
                <span className="layer-switch"><i /></span>
              </button>
            ))}
          </div>
          <Popover.Arrow className="popover-arrow" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function MapTools() {
  const resetView = useTwinStore((state) => state.resetView);
  const topView = useTwinStore((state) => state.topView);
  const fitScope = useTwinStore((state) => state.fitScope);
  return (
    <div className="map-tools" role="toolbar" aria-label="地图操作">
      <Hint label="复位视角">
        <button type="button" className="map-tool-button" aria-label="复位视角" onClick={() => resetView()}>
          <ArrowCounterClockwise size={18} />
        </button>
      </Hint>
      <Hint label="俯视当前楼层">
        <button type="button" className="map-tool-button" aria-label="俯视当前楼层" onClick={() => topView()}>
          <ArrowUp size={18} />
        </button>
      </Hint>
      <Hint label="适应楼层">
        <button type="button" className="map-tool-button" aria-label="适应楼层" onClick={() => fitScope()}>
          <ArrowsOutSimple size={18} />
        </button>
      </Hint>
      <LayerPopoverButton />
    </div>
  );
}

export function SourceChip() {
  const data = useTwinData();
  const mode = useTwinStore((state) => state.mode);
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const floor = data.floorById.get(floorId);
  if (floorView === 'all') {
    const floorIds = data.floors.map((item) => item.id).join(' / ');
    const alignmentWarning = data.floors.some((item) => item.alignment?.status === 'needs_confirmation');
    return (
      <div className="source-chip">
        <i />
        <span>{floorIds} · 多层堆叠</span>
        <em>近似重建</em>
        {alignmentWarning && <b className="source-chip__warn">坐标需确认</b>}
      </div>
    );
  }
  if (!floor) {
    return (
      <div className="source-chip is-muted">
        <i />
        <span>{floorId} · 地图未发布</span>
      </div>
    );
  }
  return (
    <div className="source-chip">
      <i />
      <span>{floor.provenance.label}</span>
      <em>{mode === 'plan' ? '平面' : '立体'} · {geometrySourceLabel(floor.provenance.source)} · 近似重建</em>
      {floor.alignment?.status === 'needs_confirmation' && <b className="source-chip__warn">坐标需确认</b>}
    </div>
  );
}

export function MapEmptyState() {
  const data = useTwinData();
  const floorId = useTwinStore((state) => state.floorId);
  const floorView = useTwinStore((state) => state.floorView);
  const setFloor = useTwinStore((state) => state.setFloor);
  const floor = data.registryFloorById.get(floorId);
  if (floorView === 'all' || data.floorById.has(floorId)) return null;
  const published = Boolean(floor?.published);
  return (
    <div className="map-empty-state" role="status">
      <div className="map-empty-state__icon"><MapTrifold size={28} /></div>
      <strong>{floorId} {published ? '主场景尚未接入' : '地图尚未发布'}</strong>
      <p>
        {published
          ? `${floor?.name ?? '该楼层'} 已有图档版本，但主场景仍只加载 1F / 2F 的近似几何。设备仍可在索引与时间透镜中查看。`
          : `${floor?.name ?? '该楼层'} 的设备仍可在索引与时间透镜中查看。1F / 2F 已提供近似重建。`}
      </p>
      <button type="button" onClick={() => setFloor('1F', { preserveSelection: true })}>
        返回 1F 地图
      </button>
    </div>
  );
}

export function MapFilterChip() {
  const filters = useTwinStore((state) => state.filters);
  const clearFilters = useTwinStore((state) => state.clearFilters);
  const count = activeFilterCount(filters);
  if (!count) return null;
  const summary = activeFilterSummary(filters);
  return (
    <div className="map-filter-chip" title={summary.join(' · ')} role="status">
      <FunnelSimple size={13} />
      <span>筛选 {count}</span>
      <em>{summary[0]}</em>
      <button type="button" onClick={clearFilters} aria-label="清除共享筛选" title="清除共享筛选">
        <X size={12} />
      </button>
    </div>
  );
}

export function MapSourceLegend() {
  return (
    <div className="map-legend" aria-label="地图图例">
      <span><i className="legend-dot legend-dot--online" />在线</span>
      <span><i className="legend-dot legend-dot--offline" />离线</span>
      <span><i className="legend-dot legend-dot--alarm" />告警</span>
    </div>
  );
}
