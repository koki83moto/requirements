import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import type { User } from 'firebase/auth';

import { db, storage } from './firebase';
import type { Receipt } from '../types';

const RECEIPTS = 'receipts';
const MY_LIST_LIMIT = 200;
const ADMIN_LIST_LIMIT = 500;

function toReceipt(snap: QueryDocumentSnapshot): Receipt {
  const data = snap.data();
  return {
    id: snap.id,
    userId: data.userId ?? '',
    applicantName: data.applicantName ?? '（不明）',
    purpose: data.purpose ?? '',
    receiptImageUrl: data.receiptImageUrl ?? null,
    storagePath: data.storagePath ?? '',
    extractedData: data.extractedData ?? null,
    ocrStatus: data.ocrStatus ?? 'pending',
    ocrError: data.ocrError ?? null,
    isReimbursed: Boolean(data.isReimbursed),
    reimbursedAt: data.reimbursedAt ?? null,
    reimbursedBy: data.reimbursedBy ?? null,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

/** ログイン中のユーザーが会計係（管理者）かどうかを判定する */
export async function checkIsAdmin(uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    // 権限エラー等はすべて「管理者ではない」として扱う
    return false;
  }
}

/** 自分の申請一覧をリアルタイム購読する */
export function subscribeMyReceipts(
  uid: string,
  onData: (receipts: Receipt[]) => void,
  onError: (error: Error) => void,
) {
  const q = query(
    collection(db, RECEIPTS),
    where('userId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(MY_LIST_LIMIT),
  );
  return onSnapshot(q, (snap) => onData(snap.docs.map(toReceipt)), onError);
}

/** 全メンバーの申請一覧をリアルタイム購読する（会計係のみ） */
export function subscribeAllReceipts(
  onData: (receipts: Receipt[]) => void,
  onError: (error: Error) => void,
) {
  const q = query(collection(db, RECEIPTS), orderBy('createdAt', 'desc'), limit(ADMIN_LIST_LIMIT));
  return onSnapshot(q, (snap) => onData(snap.docs.map(toReceipt)), onError);
}

export interface CreateReceiptInput {
  user: User;
  applicantName: string;
  purpose: string;
  file: File;
  onProgress?: (percent: number) => void;
}

/**
 * 申請を作成する。
 *  1. Firestore に `ocrStatus: 'pending'` の申請ドキュメントを作成
 *  2. Cloud Storage の `receipts/{uid}/{receiptId}.jpg` へ画像をアップロード
 *  3. アップロード完了をトリガーに Cloud Functions が OCR 結果を書き戻す
 */
export async function createReceipt({
  user,
  applicantName,
  purpose,
  file,
  onProgress,
}: CreateReceiptInput): Promise<string> {
  // ドキュメント ID を先に確定させ、Storage のパスに埋め込む
  const receiptRef = doc(collection(db, RECEIPTS));
  const extension = file.type === 'image/png' ? 'png' : 'jpg';
  const storagePath = `receipts/${user.uid}/${receiptRef.id}.${extension}`;

  await setDoc(receiptRef, {
    userId: user.uid,
    applicantName: applicantName.trim(),
    purpose: purpose.trim(),
    storagePath,
    receiptImageUrl: null,
    extractedData: null,
    ocrStatus: 'pending',
    ocrError: null,
    isReimbursed: false,
    reimbursedAt: null,
    reimbursedBy: null,
    createdAt: serverTimestamp(),
    updatedAt: null,
  });

  const task = uploadBytesResumable(ref(storage, storagePath), file, {
    contentType: file.type || 'image/jpeg',
    // Cloud Functions 側でドキュメントを特定するためのメタデータ
    customMetadata: { receiptId: receiptRef.id, uid: user.uid },
  });

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => onProgress?.(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
      (error) => {
        // アップロードに失敗した申請は残さない
        void deleteDoc(receiptRef).catch(() => undefined);
        reject(error);
      },
      () => resolve(),
    );
  });

  return receiptRef.id;
}

/** 返金ステータスを更新する（会計係のみ） */
export async function setReimbursed(receiptId: string, isReimbursed: boolean, adminUid: string) {
  await updateDoc(doc(db, RECEIPTS, receiptId), {
    isReimbursed,
    reimbursedAt: isReimbursed ? serverTimestamp() : null,
    reimbursedBy: isReimbursed ? adminUid : null,
    updatedAt: serverTimestamp(),
  });
}

/** 用途を修正する（本人・未払いのもののみ） */
export async function updatePurpose(receiptId: string, purpose: string) {
  await updateDoc(doc(db, RECEIPTS, receiptId), {
    purpose: purpose.trim(),
    updatedAt: serverTimestamp(),
  });
}

/** 申請を取り下げる（画像もあわせて削除する） */
export async function deleteReceipt(receipt: Receipt) {
  await deleteDoc(doc(db, RECEIPTS, receipt.id));
  if (receipt.storagePath) {
    await deleteObject(ref(storage, receipt.storagePath)).catch(() => undefined);
  }
}

/**
 * 表示用の画像 URL を取得する。
 * Cloud Functions がまだ URL を書き込んでいない場合は Storage から直接取得する。
 */
export async function resolveImageUrl(receipt: Receipt): Promise<string | null> {
  if (receipt.receiptImageUrl) return receipt.receiptImageUrl;
  if (!receipt.storagePath) return null;
  try {
    return await getDownloadURL(ref(storage, receipt.storagePath));
  } catch {
    return null;
  }
}
