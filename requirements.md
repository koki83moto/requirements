# 領収書精算管理アプリ（PWA） 要件定義書

## 1. プロジェクトの目的
サークルの会計業務において、紙の領収書の受け渡しによる紛失（自腹発生）や、立替金の未払い・返金状況の不透明さを解消するため、スマートフォンから直接領収書を撮影・アップロードし、ステータスを一元管理できるWebアプリ（PWA）を開発する。

## 2. アーキテクチャと技術スタック
開発環境はWindowsであり、OSを問わずメンバー全員が利用できるようWebアプリ（PWA）として実装する。

*   **フロントエンド:** HTML, CSS, Vanilla JavaScript (またはReact等の軽量なセットアップ。Claudeに最適なものを選択させる)
    *   スマートフォンのブラウザからのアクセスを前提としたモバイルファーストなUI。
*   **バックエンド / データベース:** Firebase
    *   **Cloud Firestore:** 申請データや返金ステータスの保存・リアルタイム同期。
    *   **Cloud Storage:** 撮影された領収書画像の保存。
    *   **Firebase Authentication:** Googleログイン等によるユーザー認証（誰が申請したかを特定するため）。
*   **AI OCR処理:** Cloud Functions for Firebase (Node.js) + Gemini API (または Claude API)
    *   Storageへの画像アップロードをトリガーに発火し、画像から情報を抽出する。

## 3. アプリケーションの機能要件

### 3.1. ユーザー（一般メンバー）向け機能
1.  **ログイン機能:** 
    *   Firebase Authを用いた認証（例：Googleログイン）。
2.  **領収書の撮影・アップロード機能:**
    *   HTMLの `<input type="file" accept="image/*" capture="environment">` を利用し、スマホの背面カメラを直接起動。
    *   撮影した画像のプレビュー表示。
    *   フロントエンドでの画像圧縮（任意だが推奨。通信量削減のため）。
    *   Cloud Storageへの画像アップロード。
3.  **申請情報の入力:**
    *   「用途」（テキスト入力）。
    *   「申請者名」（ログイン情報から自動取得、または手入力）。
4.  **申請履歴・ステータス確認機能:**
    *   自分が申請した領収書の一覧表示（Firestoreから取得）。
    *   各申請のステータス（「未払い」「返金済み」）の確認。

### 3.2. バックグラウンド自動処理（Cloud Functions）
1.  **画像認識とデータ抽出（OCR）:**
    *   Cloud Storageへの新規アップロードをトリガーに実行。
    *   LLM API（Gemini等）に対して画像データを送信。
    *   画像から以下の情報をJSON形式で抽出するようプロンプトを構成：
        *   店舗名
        *   日付
        *   購入した商品と金額のリスト
        *   合計金額
2.  **Firestoreへのデータ保存:**
    *   抽出したOCRデータと、ユーザーが入力したメタデータ（用途、申請者名）、画像のStorage URLを結合し、Firestoreの `receipts` コレクションに保存する。
    *   初期ステータスとして `isReimbursed: false` (未払い) を設定する。

### 3.3. 会計係（管理者）向け機能
1.  **全メンバーの申請一覧表示:**
    *   Firestoreから全ユーザーの申請データを取得し、一覧表示。
2.  **返金ステータスの更新:**
    *   各申請データに対して、返金済みか未払いかを切り替えるUI（チェックボックスやトグルボタン）。
    *   ステータス変更時にFirestoreの `isReimbursed` フィールドを更新する。

## 4. データベース設計 (Firestore)

**コレクション:** `receipts`

| フィールド名 | 型 | 説明 |
| :--- | :--- | :--- |
| `userId` | String | 申請者のUID (Firebase Auth連携用) |
| `applicantName` | String | 申請者の名前 |
| `purpose` | String | 用途 |
| `receiptImageUrl` | String | Storage内の領収書画像のダウンロードURL |
| `extractedData` | Map | OCRで抽出したデータ群 |
|  ├ `storeName` | String | 店舗名 |
|  ├ `date` | Timestamp/String | 領収書の日付 |
|  ├ `items` | Array | 購入品目と金額のリスト [{name: "商品A", price: 100}, ...] |
|  └ `totalAmount` | Number | 合計金額 |
| `isReimbursed` | Boolean | 返金済みフラグ（初期値: false） |
| `createdAt` | Timestamp | アプリでの申請日時 |

## 5. セキュリティ要件 (Firebase Security Rules)
*   **Storage:** 認証済みユーザーのみ画像のアップロードと読み取りが可能。
*   **Firestore:**
    *   一般メンバー：自分の `userId` に紐づくデータのみ読み取り可能。新しいデータの作成は可能。
    *   会計係（管理者）：全データの読み取りが可能。全データの `isReimbursed` ステータスの更新が可能（※管理者を識別する仕組み、例えば特定のUIDのリストやカスタムクレーム等が必要）。