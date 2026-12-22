import { FunnelSimple, X } from '@phosphor-icons/react';
import { useTwinStore } from '@/stores/useTwinStore';
import { activeFilterCount, activeFilterSummary } from '@/lib/filters';

/**
 * One readable summary of the shared cross-filter. The individual chart
 * controls live beside the chart, but every view consumes the same state.
 */
export function FilterSummary({ compact = false }: { compact?: boolean }) {
  const filters = useTwinStore((state) => state.filters);
  const clearFilters = useTwinStore((state) => state.clearFilters);
  const count = activeFilterCount(filters);
  if (!count) return null;
  const summary = activeFilterSummary(filters);
  return (
    <div className={`filter-summary${compact ? ' filter-summary--compact' : ''}`} role="status">
      <span className="filter-summary__icon"><FunnelSimple size={13} /></span>
      <span className="filter-summary__body">
        <strong>{summary[0]}</strong>
        {summary.length > 1 && <small>{summary.slice(1).join(' · ')}</small>}
      </span>
      <button type="button" className="filter-summary__clear" onClick={clearFilters} aria-label="清除共享筛选" title="清除共享筛选">
        <X size={13} />
      </button>
    </div>
  );
}
