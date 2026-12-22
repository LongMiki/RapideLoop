import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowCounterClockwise,
  ArrowsOutSimple,
  Buildings,
  ClockCounterClockwise,
  Command,
  Elevator,
  ListBullets,
  MapPin,
  MapTrifold,
  MagnifyingGlass,
  StackSimple,
  X
} from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { useFocusActions } from '@/lib/useFocusActions';
import { severityClass, QUEUE_ALARM_NAMES, QUEUE_DEVICE_IDS } from '@/lib/severity';
import type { Severity } from '@/types';

interface SearchItem {
  id: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  kind: 'command' | 'device' | 'space' | 'event' | 'floor';
  severity?: Severity | null;
  onSelect: () => void;
}

interface SearchSection {
  label: string;
  items: SearchItem[];
}

function matches(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle);
}

export function SearchCommandDialog() {
  const data = useTwinData();
  const navigate = useNavigate();
  const location = useLocation();
  const open = useTwinStore((state) => state.searchOpen);
  const setOpen = useTwinStore((state) => state.setSearchOpen);
  const mode = useTwinStore((state) => state.mode);
  const floorView = useTwinStore((state) => state.floorView);
  const selectedId = useTwinStore((state) => state.selectedId);
  const setMode = useTwinStore((state) => state.setMode);
  const setFloorView = useTwinStore((state) => state.setFloorView);
  const setTimePreset = useTwinStore((state) => state.setTimePreset);
  const fitScope = useTwinStore((state) => state.fitScope);
  const resetView = useTwinStore((state) => state.resetView);
  const clearSelection = useTwinStore((state) => state.clearSelection);
  const { focusDevice, focusById, focusEvent } = useFocusActions();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const sections = useMemo<SearchSection[]>(() => {
    const needle = query.trim().toLowerCase();
    const close = () => setOpen(false);
    const commands: Array<{ label: string; keywords: string; icon: ReactNode; run: () => void }> = [
      {
        label: mode === '3d' ? '切换到平面视图' : '切换到立体视图',
        keywords: 'mode plan 3d 平面 立体 视图',
        icon: <MapTrifold size={17} />,
        run: () => setMode(mode === '3d' ? 'plan' : '3d')
      },
      {
        label: floorView === 'all' ? '隔离当前楼层' : '显示全部楼层',
        keywords: 'floor all 楼层 堆叠 隔离',
        icon: <StackSimple size={17} />,
        run: () => setFloorView(floorView === 'all' ? 'single' : 'all')
      },
      {
        label: '适应当前范围',
        keywords: 'fit 适应 楼层 视角',
        icon: <ArrowsOutSimple size={17} />,
        run: () => fitScope()
      },
      {
        label: '复位视角',
        keywords: 'reset 复位 视角',
        icon: <ArrowCounterClockwise size={17} />,
        run: () => resetView()
      },
      {
        label: '时间透镜切换至 7 日',
        keywords: 'time lens 时间 透镜 7日 七日',
        icon: <ClockCounterClockwise size={17} />,
        run: () => setTimePreset('7d')
      },
      {
        label: '打开设备索引',
        keywords: 'devices list 设备 索引 列表',
        icon: <ListBullets size={17} />,
        run: () => navigate({ pathname: '/devices', search: location.search })
      }
    ];
    if (selectedId) {
      commands.push({
        label: '清除当前选择',
        keywords: 'clear selection 清除 选择 取消',
        icon: <X size={17} />,
        run: () => clearSelection()
      });
    }

    const priorityDevices = QUEUE_DEVICE_IDS
      .map((id) => data.deviceById.get(id))
      .filter((device): device is NonNullable<typeof device> => Boolean(device))
      .sort((a, b) => (a.severity ?? 9) - (b.severity ?? 9) || a.id.localeCompare(b.id));

    const deviceSection = (needle
      ? data.devices.filter((device) => matches(`${device.id} ${device.label} ${device.location} ${device.floor}`, needle)).slice(0, 7)
      : priorityDevices
    ).map<SearchItem>((device) => ({
      id: `device:${device.id}`,
      title: `${device.id} · ${device.label}`,
      subtitle: `${device.floor} · ${device.location}${device.connectivity === 'offline' ? ' · 离线' : ''}`,
      icon: <Elevator size={17} />,
      kind: 'device',
      severity: device.severity,
      onSelect: () => focusDevice(device.id, 'search')
    }));

    const spaceSection = needle
      ? [...data.entityById.values()]
          .filter((entity) => entity.kind === 'space' && entity.label !== '未命名空间')
          .filter((entity) => matches(`${entity.label} ${entity.floorId}`, needle))
          .slice(0, 6)
          .map<SearchItem>((entity) => ({
            id: `space:${entity.id}`,
            title: entity.label,
            subtitle: `${entity.floorId} · 空间`,
            icon: <MapPin size={17} />,
            kind: 'space',
            onSelect: () => focusById(entity.id, 'search')
          }))
      : [];

    const eventSection = needle
      ? data.events
          .filter((event) => matches(`${event.id} ${event.title} ${event.deviceId} ${event.time}`, needle))
          .slice(0, 6)
          .map<SearchItem>((event) => ({
            id: `event:${event.key}`,
            title: `${event.title} · ${event.id}`,
            subtitle: `${event.time} · ${event.deviceId}`,
            icon: <ClockCounterClockwise size={17} />,
            kind: 'event',
            severity: event.severity,
            onSelect: () => focusEvent(event.key, 'search')
          }))
      : [];

    const floorSection = needle
      ? data.registryFloorById.size
        ? [...data.registryFloorById.values()]
            .filter((floor) => matches(`${floor.id} ${floor.name}`, needle))
            .map<SearchItem>((floor) => ({
              id: `floor:${floor.id}`,
              title: floor.name,
              subtitle: data.floorById.has(floor.id)
                ? '已发布 · 主场景已接入'
                : floor.published
                  ? '已发布图档 · 主场景未接入'
                  : '地图尚未发布',
              icon: <Buildings size={17} />,
              kind: 'floor',
              onSelect: () => focusById(`floor:${floor.id}`, 'search')
            }))
        : []
      : [];

    const commandSection = commands
      .filter((command) => !needle || matches(`${command.label} ${command.keywords}`, needle))
      .map<SearchItem>((command) => ({
        id: `command:${command.label}`,
        title: command.label,
        subtitle: '快捷操作',
        icon: command.icon,
        kind: 'command',
        onSelect: command.run
      }));

    const result: SearchSection[] = [{ label: needle ? '操作' : '快捷操作', items: commandSection }];
    if (deviceSection.length) result.push({ label: needle ? '设备' : '优先关注', items: deviceSection });
    if (spaceSection.length) result.push({ label: '空间', items: spaceSection });
    if (eventSection.length) result.push({ label: '事件', items: eventSection });
    if (floorSection.length) result.push({ label: '楼层', items: floorSection });
    return result.filter((section) => section.items.length > 0);
  }, [clearSelection, data, fitScope, floorView, focusById, focusDevice, focusEvent, location.search, mode, navigate, query, resetView, selectedId, setFloorView, setMode, setOpen, setTimePreset]);

  const flatItems = useMemo(() => sections.flatMap((section) => section.items), [sections]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(`[data-result-index="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const select = (item: SearchItem | undefined) => {
    if (!item) return;
    item.onSelect();
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => (flatItems.length ? (current + 1) % flatItems.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => (flatItems.length ? (current - 1 + flatItems.length) % flatItems.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      select(flatItems[activeIndex]);
    }
  };

  let runningIndex = -1;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-overlay" />
        <Dialog.Content className="search-dialog" aria-describedby="search-description">
          <Dialog.Title className="sr-only">搜索与快捷操作</Dialog.Title>
          <Dialog.Description id="search-description" className="sr-only">
            搜索设备、空间和事件，或执行地图快捷操作。
          </Dialog.Description>
          <div className="search-dialog__input-row">
            <MagnifyingGlass size={20} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder="搜索设备、空间、事件，或输入操作…"
              aria-label="搜索"
              autoFocus
              autoComplete="off"
              spellCheck={false}
            />
            <span className="search-dialog__escape">ESC</span>
          </div>
          <div className="search-dialog__results" ref={listRef}>
            {sections.map((section) => (
              <div className="search-section" key={section.label}>
                <div className="search-section__label">{section.label}</div>
                {section.items.map((item) => {
                  runningIndex += 1;
                  const index = runningIndex;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      data-result-index={index}
                      className={`search-result${activeIndex === index ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => select(item)}
                    >
                      <span className={`search-result__icon${item.severity ? ` ${severityClass(item.severity)}` : ''}`}>{item.icon}</span>
                      <span className="search-result__body">
                        <strong>{item.title}</strong>
                        <span>{item.subtitle}</span>
                      </span>
                      <span className="search-result__kind">
                        {item.kind === 'command' ? '↵' : item.kind === 'device' ? '设备' : item.kind === 'space' ? '空间' : item.kind === 'event' ? '事件' : '楼层'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {!flatItems.length && (
              <div className="search-empty">
                <strong>没有找到匹配项</strong>
                <span>试试设备编号、房间名称或“楼层”。</span>
              </div>
            )}
          </div>
          <div className="search-dialog__footer">
            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
            <span><kbd>↵</kbd> 打开</span>
            <span><kbd>esc</kbd> 关闭</span>
            <span className="search-dialog__brand"><Command size={12} /> RapideLoop 命令</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
