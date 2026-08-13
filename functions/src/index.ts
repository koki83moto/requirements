/**
 * Cloud Functions for Firebase
 *
 *  1. processReceiptImage
 *     Cloud Storage への画像アップロードをトリガーに Gemini で OCR を実行し、
 *     抽出結果と画像 URL を Firestore の receipts ドキュメントに書き戻す。
 *
 *  2. cleanupReceiptImage
 *     receipts ドキュメントが削除されたら、対応する画像も削除する
 *     （会計係が他メンバーの申請を削除した場合の孤立ファイル対策）。
 */
import { randomUUID } from 'crypto';

import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { onObjectFinalized } from 'firebase-functions/v2/storage';
import { logger } from 'firebase-functions/v2';

import { extractReceiptData } from './gemini';

initializeApp();

const geminiApiKey = defineSecret('GEMINI_API_KEY');
const functionsRegion = defineString('FUNCTIONS_REGION', { default: 'us-central1' });
const geminiModel = defineString('GEMINI_MODEL', { default: 'gemini-3.5-flash' });
// onObjectFinalized は FIREBASE_CONFIG からバケット名を解決しようとするが、
// デプロイ時の解析フェーズでこれが失敗しタイムアウトする問題があるため明示的に指定する。
const storageBucket = defineString('STORAGE_BUCKET');

const RECEIPTS = 'receipts';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Firebase SDK と同じ形式の公開ダウンロード URL を組み立てる */
function buildDownloadUrl(bucket: string, objectPath: string, token: string): string {
  return (
    `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/` +
    `${encodeURIComponent(objectPath)}?alt=media&token=${token}`
  );
}

export const processReceiptImage = onObjectFinalized(
  {
    region: functionsRegion,
    bucket: storageBucket,
    memory: '512MiB',
    timeoutSeconds: 120,
    retry: false,
    secrets: [geminiApiKey],
  },
  async (event) => {
    const { name: objectPath, bucket, contentType, metadata, size } = event.data;

    // ---- 対象外のオブジェクトを除外 ----
    if (!objectPath?.startsWith('receipts/')) return;
    if (!contentType?.startsWith('image/')) {
      logger.info('画像以外のファイルのためスキップします', { objectPath, contentType });
      return;
    }

    const receiptId = metadata?.receiptId;
    if (!receiptId) {
      logger.warn('receiptId メタデータが無いためスキップします', { objectPath });
      return;
    }

    const docRef = getFirestore().collection(RECEIPTS).doc(receiptId);
    const snap = await docRef.get();
    if (!snap.exists) {
      logger.warn('対応する申請ドキュメントがありません', { receiptId, objectPath });
      return;
    }

    const doc = snap.data() ?? {};
    // アップロード者と申請者が一致しない画像は処理しない（なりすまし対策）
    if (metadata?.uid && doc.userId && metadata.uid !== doc.userId) {
      logger.error('アップロード者と申請者が一致しません', { receiptId });
      return;
    }
    // 再実行（リトライ・重複イベント）で二重に課金しないための冪等性チェック
    if (doc.ocrStatus === 'done' || doc.ocrStatus === 'processing') {
      logger.info('すでに処理済み/処理中のためスキップします', { receiptId, status: doc.ocrStatus });
      return;
    }

    await docRef.update({ ocrStatus: 'processing', updatedAt: FieldValue.serverTimestamp() });

    try {
      const file = getStorage().bucket(bucket).file(objectPath);

      if (Number(size) > MAX_IMAGE_BYTES) {
        throw new Error('画像サイズが上限（10MB）を超えています');
      }

      // ---- 公開ダウンロード URL を用意する ----
      const [fileMetadata] = await file.getMetadata();
      let token = (fileMetadata.metadata?.firebaseStorageDownloadTokens as string | undefined)
        ?.split(',')[0];
      if (!token) {
        token = randomUUID();
        await file.setMetadata({
          metadata: { ...fileMetadata.metadata, firebaseStorageDownloadTokens: token },
        });
      }
      const receiptImageUrl = buildDownloadUrl(bucket, objectPath, token);

      // ---- Gemini で OCR ----
      const [buffer] = await file.download();
      const extractedData = await extractReceiptData(
        buffer.toString('base64'),
        contentType,
        geminiApiKey.value(),
        geminiModel.value(),
      );

      await docRef.update({
        receiptImageUrl,
        extractedData,
        ocrStatus: 'done',
        ocrError: null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      logger.info('OCR が完了しました', {
        receiptId,
        storeName: extractedData.storeName,
        totalAmount: extractedData.totalAmount,
        itemCount: extractedData.items.length,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('OCR に失敗しました', { receiptId, objectPath, message });

      // 画像 URL だけでも保存しておけば、会計係が目視で確認できる
      await docRef
        .update({
          ocrStatus: 'failed',
          ocrError: message.slice(0, 300),
          updatedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => undefined);
    }
  },
);

export const cleanupReceiptImage = onDocumentDeleted(
  { region: functionsRegion, document: `${RECEIPTS}/{receiptId}` },
  async (event) => {
    const storagePath = event.data?.data()?.storagePath;
    if (typeof storagePath !== 'string' || !storagePath.startsWith('receipts/')) return;

    try {
      await getStorage().bucket().file(storagePath).delete({ ignoreNotFound: true });
      logger.info('申請削除に伴い画像を削除しました', { storagePath });
    } catch (error) {
      logger.warn('画像の削除に失敗しました', { storagePath, error });
    }
  },
);
