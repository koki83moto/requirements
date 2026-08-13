import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';

import { formatYen } from '../lib/format';
import { setReimbursed, subscribeAllReceipts } from '../lib/receipts';
import type { Receipt, StatusFilter } from '../types';
import { ImageViewer } from './ImageViewer';
import { ReceiptCard } from './ReceiptCard';
import { applyStatusFilter, FilterTabs, SummaryBar, sumAmount } from './SummaryBar';

/** 申請者ごとの未払い合計（誰にいくら返せばよいかの早見表） */
function PerPersonSummary({ receipts }: { receipts: Receipt[] }) {
  const rows = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    for (const r of receipts.filter((x) => !x.isReimbursed)) {
      const current = map.get(r.applicantName) ?? { count: 0, total: 0 };
      map.set(r.applicantName, {
        count: current.count + 1,
        total: current.total + (r.extractedData?.totalAmount ?? 0),
      });
    }
    return [...map.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [receipts]);

  if (rows.length === 0) return null;

  return (
    <details className="card per-person">
      <summary>
        未払いの申請者別内訳（{rows.length} 名 / 合計 {formatYen(sumAmount(receipts.filter((r) => !r.isReimbursed)))}）
      </summary>
      <ul>
        {rows.map(([name, { count, total }]) => (
          <li key={name}>
            <span>
              {name} <em className="muted">{count} 件</em>
            </span>
            <strong>{formatYen(total)}</strong>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function AdminView({ user }: { user: User }) {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('unpaid');
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ url: string; caption: string } | null>(null);

  useEffect(() => {
    return subscribeAllReceipts(
      (list) => {
        setReceipts(list);
        setError(null);
      },
      (err) => {
        console.error(err);
        setError('申請一覧を取得できませんでした。会計係の権限が付与されているか確認してください。');
        setReceipts([]);
      },
    );
  }, []);

  const visible = useMemo(() => {
    const byStatus = applyStatusFilter(receipts ?? [], filter);
    const q = keyword.trim().toLowerCase();
    if (!q) return byStatus;
    return byStatus.filter((r) =>
      [r.applicantName, r.purpose, r.extractedData?.storeName ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [receipts, filter, keyword]);

  async function handleToggle(receipt: Receipt) {
    const nextValue = !receipt.isReimbursed;
    const message = nextValue
      ? `${receipt.applicantName} さんへの返金を「返金済み」にします。よろしいですか？`
      : `${receipt.applicantName} さんの申請を「未払い」に戻します。よろしいですか？`;
    if (!window.confirm(message)) return;

    setBusyId(receipt.id);
    try {
      await setReimbursed(receipt.id, nextValue, user.uid);
    } catch (err) {
      console.error(err);
      setError('ステータスの更新に失敗しました。');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="view">
      <h2 className="view-title">会計係メニュー</h2>
      <p className="view-lead">全メンバーの申請を確認し、返金ステータスを更新できます。</p>

      {receipts === null ? (
        <p className="placeholder">読み込み中…</p>
      ) : (
        <>
          <SummaryBar receipts={receipts} />
          <PerPersonSummary receipts={receipts} />
          <FilterTabs value={filter} onChange={setFilter} />

          <label className="field search-field">
            <span className="sr-only">申請者名・用途・店舗名で検索</span>
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="申請者名・用途・店舗名で検索"
            />
          </label>

          {error && <p className="alert alert-error">{error}</p>}

          {visible.length === 0 ? (
            <p className="placeholder">条件に一致する申請はありません。</p>
          ) : (
            <div className="card-list">
              {visible.map((receipt) => (
                <ReceiptCard
                  key={receipt.id}
                  receipt={receipt}
                  showApplicant
                  busy={busyId === receipt.id}
                  onToggleReimbursed={handleToggle}
                  onOpenImage={(url, r) => setViewing({ url, caption: `${r.applicantName} / ${r.purpose}` })}
                />
              ))}
            </div>
          )}
        </>
      )}

      {viewing && (
        <ImageViewer url={viewing.url} caption={viewing.caption} onClose={() => setViewing(null)} />
      )}
    </section>
  );
}
