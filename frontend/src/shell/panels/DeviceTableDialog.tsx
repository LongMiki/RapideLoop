import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowDown,
  ArrowUp,
  CaretUpDown,
  MagnifyingGlass,
  X
} from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { deviceMatchesFilters } from '@/lib/filters';
import { connectivityText, QUEUE_ALARM_NAMES, severityClass } from '@/lib/severity';
import { FilterSummary } from '../FilterSummary';

type SortKey = 'id' | 'label' | 'floor' | 'location' | 'connectivity' | 'severity' | 'direction' | 'loadKg' | 'mapPublished';

const COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: 'id', label: '编号' },
  { key: 'label', label: '名称' },
  { key: 'floor', label: '楼层' },
  { key: 'location', label: '位置' },
  { key: 'connectivity', label: '连接' },
  { key: 'severity', label: '当班告警' },
  { key: 'direction', label: '方向' },
  { key: 'loadKg', label: '载重' },
  { key: 'mapPublished', label: '地图' }
];

function valueFor(device: ReturnType<typeof useTwinData>['devices'][number], key: SortKey, published = false): string | number | null {
  switch (key) {
    case 'id': return device.id;
    case 'label': return device.label;
    case 'floor': return device.floor;
    case 'location': return device.location;
    case 'connectivity': return device.connectivity;
    case 'severity': return device.severity;
    case 'direction': return device.direction;
    case 'loadKg': return device.loadKg;
    case 'mapPublished': return (device.mapPublished || published) ? '已发布' : '未发布';
  }
}

export function DeviceTableDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const data = useTwinData();
  const selectedId = useTwinStore((state) => state.selectedId);
  const filters = useTwinStore((state) => state.filters);
  const { focusDevice } = useFocusActions();
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return data.devices
      .filter((device) => deviceMatchesFilters(device, filters, data.events))
      .filter((device) => {
        if (!needle) return true;
        return [device.id, device.label, device.floor, device.location, device.direction ?? '', String(device.loadKg ?? '')]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => {
        const left = valueFor(a, sortKey, data.publishedFloorIds.has(String(a.floor)));
        const right = valueFor(b, sortKey, data.publishedFloorIds.has(String(b.floor)));
        if (left === right) return a.id.localeCompare(b.id);
        if (left === null) return 1;
        if (right === null) return -1;
        const comparison = typeof left === 'number' && typeof right === 'number'
          ? left - right
          : String(left).localeCompare(String(right), 'zh-CN', { numeric: true });
        return sortDirection === 'asc' ? comparison : -comparison;
      });
  }, [data.devices, data.events, filters, query, sortDirection, sortKey]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDirection((value) => value === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const selectRow = (deviceId: string) => {
    focusDevice(deviceId, 'list');
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content className="dense-table-dialog" aria-describedby="dense-table-description">
          <Dialog.Title className="sr-only">设备密集表格</Dialog.Title>
          <Dialog.Description id="dense-table-description" className="sr-only">
            以表格形式查看全部设备，支持搜索、排序与共享筛选。
          </Dialog.Description>
          <header className="dense-table-dialog__header">
            <div>
              <span className="eyebrow">设备管理 · 次级视图</span>
              <h2>密集表格</h2>
              <p>共享筛选与地图选中态保持一致；点击任意行回到地图定位。</p>
            </div>
            <Dialog.Close asChild>
              <button type="button" className="icon-button" aria-label="关闭密集表格"><X size={18} /></button>
            </Dialog.Close>
          </header>
          <div className="dense-table-dialog__tools">
            <div className="panel-search dense-table-search">
              <MagnifyingGlass size={15} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="编号 / 名称 / 位置"
                aria-label="筛选密集表格"
              />
            </div>
            <FilterSummary compact />
            <span className="dense-table-count"><strong>{rows.length}</strong> / {data.devices.length} 台</span>
          </div>
          <div className="dense-table-scroll">
            <table className="dense-table">
              <thead>
                <tr>
                  {COLUMNS.map((column) => {
                    const active = sortKey === column.key;
                    return (
                      <th key={column.key} aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" onClick={() => toggleSort(column.key)}>
                          {column.label}
                          {active
                            ? (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)
                            : <CaretUpDown size={11} />}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((device) => {
                  const active = selectedId === device.id;
                  return (
                    <tr
                      key={device.id}
                      className={active ? 'is-active' : ''}
                      onClick={() => selectRow(device.id)}
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          selectRow(device.id);
                        }
                      }}
                      aria-current={active ? 'true' : undefined}
                    >
                      <td><code>{device.id}</code></td>
                      <td><strong>{device.label}</strong></td>
                      <td>{device.floor}</td>
                      <td>{device.location}</td>
                      <td>
                        <span className={`table-dot ${device.connectivity}`} />
                        {connectivityText(device.connectivity)}
                      </td>
                      <td>
                        {device.severity
                          ? <span className={`severity-pill ${severityClass(device.severity)}`}>{QUEUE_ALARM_NAMES[device.severity]}</span>
                          : <span className="table-muted">—</span>}
                      </td>
                      <td>{device.direction ?? <span className="table-muted">—</span>}</td>
                      <td>{device.loadKg === null ? <span className="table-muted">—</span> : `${device.loadKg} kg`}</td>
                      <td>{(device.mapPublished || data.publishedFloorIds.has(String(device.floor))) ? '已发布' : <span className="table-muted">未发布</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!rows.length && <div className="panel-empty">当前筛选下没有设备</div>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
