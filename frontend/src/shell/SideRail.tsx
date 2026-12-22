import { Link, useLocation } from 'react-router-dom';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowSquareOut,
  ChartBar,
  Elevator,
  GearSix,
  ListBullets,
  ShieldCheck,
  SquaresFour,
  UploadSimple
} from '@phosphor-icons/react';
import { NAV_ITEMS, type NavIcon } from './navigation';

const ICONS: Record<NavIcon, typeof SquaresFour> = {
  monitor: SquaresFour,
  devices: Elevator,
  logs: ListBullets,
  analysis: ChartBar,
  import: UploadSimple,
  permissions: ShieldCheck,
  settings: GearSix
};

function RailHint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tooltip-content" side="right" sideOffset={10}>
          {label}
          <Tooltip.Arrow className="tooltip-arrow" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function SideRail() {
  const location = useLocation();
  return (
    <nav className="side-rail" aria-label="主导航">
      <Link className="rail-brand" to={{ pathname: '/monitor', search: location.search }} aria-label="RapideLoop 总览">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" />
      </Link>
      <div className="rail-nav">
        {NAV_ITEMS.map((item) => {
          const Icon = ICONS[item.icon];
          const active = location.pathname === item.path;
          return (
            <RailHint key={item.path} label={item.label}>
              <Link
                to={{ pathname: item.path, search: item.path === '/import' ? '' : location.search }}
                className={`rail-item${active ? ' is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
              >
                <Icon size={20} weight={active ? 'fill' : 'regular'} />
                <span>{item.label}</span>
              </Link>
            </RailHint>
          );
        })}
      </div>
      <div className="rail-footer">
        <RailHint label="打开旧版演示">
          <a className="rail-utils" href="/output/S3/" target="_blank" rel="noreferrer" aria-label="打开旧版演示">
            <ArrowSquareOut size={18} />
          </a>
        </RailHint>
        <span className="rail-version">P2</span>
      </div>
    </nav>
  );
}
