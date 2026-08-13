import type { Timestamp } from 'firebase/firestore';

const yen = new Intl.NumberFormat('ja-JP', {
  style: 'currency',
  currency: 'JPY',
  maximumFractionDigits: 0,
});

const dateTime = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const dateOnly = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatYen(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return yen.format(value);
}

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts?.toDate) return '—';
  return dateTime.format(ts.toDate());
}

/** OCR が返す 'YYYY-MM-DD' 文字列を表示用に整形する */
export function formatReceiptDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return dateOnly.format(parsed);
}
