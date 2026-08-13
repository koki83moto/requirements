import { formatYen } from '../lib/format';
import type { Receipt, StatusFilter } from '../types';

export function sumAmount(receipts: Receipt[]): number {
  return receipts.reduce((total, r) => total + (r.extractedData?.totalAmount ?? 0), 0);
}

export function SummaryBar({ receipts }: { receipts: Receipt[] }) {
  const unpaid = receipts.filter((r) => !r.isReimbursed);
  const paid = receipts.filter((r) => r.isReimbursed);

  return (
    <div className="summary">
      <div className="summary-item summary-unpaid">
        <span className="summary-label">未払い {unpaid.length} 件</span>
        <strong className="summary-value">{formatYen(sumAmount(unpaid))}</strong>
      </div>
      <div className="summary-item">
        <span className="summary-label">返金済み {paid.length} 件</span>
        <strong className="summary-value">{formatYen(sumAmount(paid))}</strong>
      </div>
    </div>
  );
}

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: 'unpaid', label: '未払い' },
  { value: 'reimbursed', label: '返金済み' },
];

export function FilterTabs({
  value,
  onChange,
}: {
  value: StatusFilter;
  onChange: (next: StatusFilter) => void;
}) {
  return (
    <div className="filter-tabs" role="tablist" aria-label="ステータスで絞り込み">
      {FILTERS.map((filter) => (
        <button
          key={filter.value}
          type="button"
          role="tab"
          aria-selected={value === filter.value}
          className={`filter-tab ${value === filter.value ? 'is-active' : ''}`}
          onClick={() => onChange(filter.value)}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );
}

export function applyStatusFilter(receipts: Receipt[], filter: StatusFilter): Receipt[] {
  if (filter === 'unpaid') return receipts.filter((r) => !r.isReimbursed);
  if (filter === 'reimbursed') return receipts.filter((r) => r.isReimbursed);
  return receipts;
}
