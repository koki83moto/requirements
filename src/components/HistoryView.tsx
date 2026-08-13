import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';

import { deleteReceipt, subscribeMyReceipts, updatePurpose } from '../lib/receipts';
import type { Receipt, StatusFilter } from '../types';
import { ImageViewer } from './ImageViewer';
import { ReceiptCard } from './ReceiptCard';
import { applyStatusFilter, FilterTabs, SummaryBar } from './SummaryBar';

export function HistoryView({ user }: { user: User }) {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ url: string; caption: string } | null>(null);

  useEffect(() => {
    setReceipts(null);
    return subscribeMyReceipts(
      user.uid,
      (list) => {
        setReceipts(list);
        setError(null);
      },
      (err) => {
        console.error(err);
        setError('申請履歴を取得できませんでした。時間をおいて再読み込みしてください。');
        setReceipts([]);
      },
    );
  }, [user.uid]);

  const visible = useMemo(() => applyStatusFilter(receipts ?? [], filter), [receipts, filter]);

  async function handleEditPurpose(receipt: Receipt) {
    const next = window.prompt('用途を修正します', receipt.purpose);
    if (next === null || next.trim() === '' || next.trim() === receipt.purpose) return;
    try {
      await updatePurpose(receipt.id, next);
    } catch (err) {
      console.error(err);
      setError('用途の更新に失敗しました。');
    }
  }

  async function handleDelete(receipt: Receipt) {
    if (!window.confirm('この申請を取り下げます。よろしいですか？')) return;
    try {
      await deleteReceipt(receipt);
    } catch (err) {
      console.error(err);
      setError('申請の取り下げに失敗しました。返金済みの申請は会計係にご相談ください。');
    }
  }

  return (
    <section className="view">
      <h2 className="view-title">申請履歴</h2>

      {receipts === null ? (
        <p className="placeholder">読み込み中…</p>
      ) : (
        <>
          <SummaryBar receipts={receipts} />
          <FilterTabs value={filter} onChange={setFilter} />
          {error && <p className="alert alert-error">{error}</p>}

          {visible.length === 0 ? (
            <p className="placeholder">
              {receipts.length === 0
                ? 'まだ申請がありません。「申請」タブから領収書を登録しましょう。'
                : '条件に一致する申請はありません。'}
            </p>
          ) : (
            <div className="card-list">
              {visible.map((receipt) => (
                <ReceiptCard
                  key={receipt.id}
                  receipt={receipt}
                  onEditPurpose={handleEditPurpose}
                  onDelete={receipt.isReimbursed ? undefined : handleDelete}
                  onOpenImage={(url, r) => setViewing({ url, caption: r.purpose })}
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
