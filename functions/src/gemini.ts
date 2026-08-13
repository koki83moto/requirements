/**
 * Gemini API（Generative Language API）を使って領収書画像から
 * 店舗名・日付・明細・合計金額を抽出する。
 * 追加の SDK 依存を持たず、Node.js 20 の fetch で REST を直接呼び出す。
 */

export interface ReceiptItem {
  name: string;
  price: number;
}

export interface ExtractedData {
  storeName: string | null;
  date: string | null;
  items: ReceiptItem[];
  totalAmount: number | null;
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 60_000;

const PROMPT = `あなたは日本の経費精算を担当する会計アシスタントです。
添付された領収書・レシートの画像を読み取り、指定された JSON スキーマに従って情報を抽出してください。

抽出ルール:
- storeName: 発行元の店舗名・会社名。ロゴや但し書きから判断する。読み取れない場合は null。
- date: 領収書の発行日を "YYYY-MM-DD" 形式で返す。和暦（令和など）は西暦に変換する。読み取れない場合は null。
- items: 購入品目の一覧。name は商品名、price は税込の金額（円）を整数で返す。
        小計・値引き・お預り・お釣り・ポイントは items に含めない。
        明細が読み取れない場合は空配列にする。
- totalAmount: 支払total（合計）金額を整数（円）で返す。「合計」「お会計」「計」等の表記を優先する。
              読み取れない場合は null。
- 金額に含まれるカンマや「¥」「円」は取り除き、数値のみにする。
- 推測で値を作らないこと。判断できない項目は null または空配列にする。`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    storeName: { type: 'STRING', nullable: true },
    date: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          price: { type: 'NUMBER' },
        },
        required: ['name', 'price'],
      },
    },
    totalAmount: { type: 'NUMBER', nullable: true },
  },
  required: ['storeName', 'date', 'items', 'totalAmount'],
};

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^\d.-]/g, '');
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed)) return Math.round(parsed);
  }
  return null;
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/(\d{4})\D{1,2}(\d{1,2})\D{1,2}(\d{1,2})/);
  if (!match) return null;
  const [, y, m, d] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/** LLM の出力を信用しすぎず、想定した型に正規化する */
export function normalizeExtracted(raw: unknown): ExtractedData {
  const obj = (raw ?? {}) as Record<string, unknown>;

  const items: ReceiptItem[] = Array.isArray(obj.items)
    ? obj.items
        .map((entry) => {
          const item = (entry ?? {}) as Record<string, unknown>;
          const price = toNumberOrNull(item.price);
          const name = typeof item.name === 'string' ? item.name.trim() : '';
          return name && price !== null ? { name: name.slice(0, 120), price } : null;
        })
        .filter((item): item is ReceiptItem => item !== null)
        .slice(0, 100)
    : [];

  const storeName =
    typeof obj.storeName === 'string' && obj.storeName.trim()
      ? obj.storeName.trim().slice(0, 120)
      : null;

  let totalAmount = toNumberOrNull(obj.totalAmount);
  // 合計が読めなくても明細が取れていれば合算して補う
  if (totalAmount === null && items.length > 0) {
    totalAmount = items.reduce((sum, item) => sum + item.price, 0);
  }

  return { storeName, date: normalizeDate(obj.date), items, totalAmount };
}

/**
 * 画像データを Gemini に送り、抽出結果を返す。
 * @param imageBase64 画像の base64 文字列
 * @param mimeType 画像の MIME タイプ
 */
export async function extractReceiptData(
  imageBase64: string,
  mimeType: string,
  apiKey: string,
  model: string,
): Promise<ExtractedData> {
  const response = await fetch(`${ENDPOINT}/${model}:generateContent?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: imageBase64 } }],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Gemini API エラー (${response.status}): ${detail.slice(0, 300)}`);
  }

  const payload = (await response.json()) as GeminiResponse;
  if (payload.promptFeedback?.blockReason) {
    throw new Error(`画像が安全性フィルタでブロックされました: ${payload.promptFeedback.blockReason}`);
  }

  const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini から解析結果を取得できませんでした');

  try {
    return normalizeExtracted(JSON.parse(text));
  } catch {
    throw new Error('Gemini の応答を JSON として解釈できませんでした');
  }
}
