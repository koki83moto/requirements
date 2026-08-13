import { useEffect, useState } from 'react';

import { formatReceiptDate, formatTimestamp, formatYen } from '../lib/format';
import { resolveImageUrl } from '../lib/receipts';
import type { Receipt } from '../types';
import { OcrBadge, ReimbursementBadge } from './StatusBadge';

interface Props {
  receipt: Receipt;
  /** 会計係の一覧では申請者名を強調表示する */
  showApplicant?: boolean;
  onToggleReimbursed?: (receipt: Receipt) => void;
  onEditPurpose?: (receipt: Receipt) => void;
  onDelete?: (receipt: Receipt) => void;
  onOpenImage?: (url: string, receipt: Receipt) => void;
  busy?: boolean;
}

export function ReceiptCard({
  receipt,
  showApplicant = false,
  onToggleReimbursed,
  onEditPurpose,
  onDelete,
  onOpenImage,
  busy = false,
}: Props) {
  const [imageUrl, setImageUrl] = useState<string | null>(receipt.receiptImageUrl);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    if (receipt.receiptImageUrl) {
      setImageUrl(receipt.receiptImageUrl);
      return;
    }
    void resolveImageUrl(receipt).then((url) => {
      if (active) setImageUrl(url);
    });
    return () => {
      active = false;
    };
  }, [receipt]);

  const data = receipt.extractedData;
  const items = data?.items ?? [];

  return (
    <article className={`card receipt-card ${receipt.isReimbursed ? 'is-paid' : ''}`}>
      <div className="receipt-thumb">
        {imageUrl ? (
          <button
            type="button"
            className="thumb-button"
            onClick={() => onOpenImage?.(imageUrl, receipt)}
            aria-label="領収書の画像を拡大表示"
          >
            <img src={imageUrl} alt={`${receipt.applicantName} の領収書`} loading="lazy" />
          </button>
        ) : (
          <div className="thumb-placeholder" aria-hidden>
            画像
            <br />
            準備中
          </div>
        )}
      </div>

      <div className="receipt-body">
        <div className="receipt-head">
          <div>
            {showApplicant && <p className="receipt-applicant">{receipt.applicantName}</p>}
            <p className="receipt-store">{data?.storeName || '店舗名 未取得'}</p>
          </div>
          <p className="receipt-amount">{formatYen(data?.totalAmount)}</p>
        </div>

        <p className="receipt-purpose">
          <span className="label">用途</span>
          {receipt.purpose}
        </p>

        <div className="receipt-meta">
          <span>領収日: {formatReceiptDate(data?.date)}</span>
          <span>申請日: {formatTimestamp(receipt.createdAt)}</span>
        </div>

        <div className="badge-row">
          <ReimbursementBadge isReimbursed={receipt.isReimbursed} />
          <OcrBadge status={receipt.ocrStatus} />
          {receipt.ocrStatus === 'failed' && receipt.ocrError && (
            <span className="ocr-error" title={receipt.ocrError}>
              {receipt.ocrError}
            </span>
          )}
        </div>

        {items.length > 0 && (
          <div className="items">
            <button
              type="button"
              className="link-button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
            >
              明細 {items.length} 件を{expanded ? '隠す' : '表示'}
            </button>
            {expanded && (
              <ul className="item-list">
                {items.map((item, index) => (
                  <li key={`${item.name}-${index}`}>
                    <span>{item.name}</span>
                    <span>{formatYen(item.price)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(onToggleReimbursed || onEditPurpose || onDelete) && (
          <div className="receipt-actions">
            {onToggleReimbursed && (
              <button
                type="button"
                className={`btn ${receipt.isReimbursed ? 'btn-ghost' : 'btn-primary'}`}
                onClick={() => onToggleReimbursed(receipt)}
                disabled={busy}
              >
                {receipt.isReimbursed ? '未払いに戻す' : '返金済みにする'}
              </button>
            )}
            {onEditPurpose && !receipt.isReimbursed && (
              <button type="button" className="btn btn-ghost" onClick={() => onEditPurpose(receipt)}>
                用途を修正
              </button>
            )}
            {onDelete && (
              <button type="button" className="btn btn-danger-ghost" onClick={() => onDelete(receipt)}>
                取り下げ
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
