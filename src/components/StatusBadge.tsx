import type { OcrStatus } from '../types';

export function ReimbursementBadge({ isReimbursed }: { isReimbursed: boolean }) {
  return (
    <span className={`badge ${isReimbursed ? 'badge-paid' : 'badge-unpaid'}`}>
      {isReimbursed ? '返金済み' : '未払い'}
    </span>
  );
}

const OCR_LABEL: Record<OcrStatus, string> = {
  pending: 'AI 解析待ち',
  processing: 'AI 解析中',
  done: '解析完了',
  failed: '解析失敗',
};

export function OcrBadge({ status }: { status: OcrStatus }) {
  if (status === 'done') return null;
  return (
    <span className={`badge badge-ocr badge-ocr-${status}`}>
      {status === 'pending' || status === 'processing' ? <span className="spinner" aria-hidden /> : null}
      {OCR_LABEL[status]}
    </span>
  );
}
