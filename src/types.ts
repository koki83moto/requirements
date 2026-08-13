import type { Timestamp } from 'firebase/firestore';

/** OCR で抽出した明細の 1 行 */
export interface ReceiptItem {
  name: string;
  price: number;
}

/** OCR (LLM) が領収書画像から抽出したデータ */
export interface ExtractedData {
  storeName: string | null;
  /** YYYY-MM-DD 形式の文字列（読み取れない場合は null） */
  date: string | null;
  items: ReceiptItem[];
  totalAmount: number | null;
}

/** バックグラウンド OCR 処理の進行状況 */
export type OcrStatus = 'pending' | 'processing' | 'done' | 'failed';

/** Firestore `receipts` コレクションのドキュメント */
export interface Receipt {
  id: string;
  userId: string;
  applicantName: string;
  purpose: string;
  /** Cloud Functions が書き込む公開ダウンロード URL */
  receiptImageUrl: string | null;
  /** Cloud Storage 上のパス（クライアントが作成時に確定させる） */
  storagePath: string;
  extractedData: ExtractedData | null;
  ocrStatus: OcrStatus;
  ocrError: string | null;
  isReimbursed: boolean;
  reimbursedAt: Timestamp | null;
  reimbursedBy: string | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type StatusFilter = 'all' | 'unpaid' | 'reimbursed';
