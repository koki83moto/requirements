# 領収書精算管理アプリ（PWA）

サークルの会計業務向けの領収書精算アプリです。スマートフォンのカメラで領収書を撮影してアップロードすると、
AI（Gemini）が店舗名・日付・明細・合計金額を自動で読み取り、返金ステータスを一元管理できます。

紙の領収書の受け渡しによる紛失（自腹の発生）と、立替金の未払い・返金状況の不透明さの解消を目的としています。

> 要件定義は [requirements.md](requirements.md) を参照してください。

---

## 主な機能

### 一般メンバー
- **Google ログイン**（Firebase Authentication）
- **領収書の撮影・アップロード** — スマホの背面カメラを直接起動（`capture="environment"`）
- **端末内での画像圧縮** — 長辺 1600px の JPEG に変換して通信量を削減
- **申請情報の入力** — 用途、申請者名（ログイン情報から自動入力・変更可）
- **申請履歴とステータス確認** — 「未払い / 返金済み」をリアルタイム表示、未払い合計金額の集計
- **PWA** — ホーム画面に追加でき、オフラインでも起動可能

### 会計係（管理者）
- **全メンバーの申請一覧**（申請者名・用途・店舗名での検索、ステータス絞り込み）
- **返金ステータスの更新** — ワンタップで「返金済み ⇄ 未払い」を切り替え
- **申請者別の未払い内訳** — 誰にいくら返金するかの早見表

### バックグラウンド処理（Cloud Functions）
- Cloud Storage への画像アップロードをトリガーに Gemini API で OCR を実行
- 抽出結果（店舗名 / 日付 / 明細 / 合計金額）と画像 URL を Firestore に書き戻す
- 申請削除時に領収書画像も自動削除

---

## 技術スタック

| レイヤー | 使用技術 |
| :--- | :--- |
| フロントエンド | React 18 + TypeScript + Vite（モバイルファースト / PWA） |
| 認証 | Firebase Authentication（Google ログイン） |
| データベース | Cloud Firestore（リアルタイム同期） |
| 画像ストレージ | Cloud Storage for Firebase |
| サーバーレス処理 | Cloud Functions for Firebase（第 2 世代 / Node.js 20 / TypeScript） |
| AI OCR | Gemini API（`gemini-3.5-flash`、JSON スキーマ指定で構造化出力） |
| ホスティング | Firebase Hosting |

### 処理の流れ

```
[スマホ] 撮影 → 端末内で圧縮
   │
   ├─(1) Firestore に申請ドキュメントを作成（ocrStatus: pending）
   └─(2) Cloud Storage へ receipts/{uid}/{receiptId}.jpg をアップロード
              │
              └─(3) onObjectFinalized トリガーで Cloud Functions 起動
                        │
                        ├─(4) Gemini API に画像を送信し JSON で抽出
                        └─(5) Firestore を更新（extractedData / receiptImageUrl / ocrStatus: done）
                                  │
                                  └─(6) onSnapshot でスマホの画面が自動更新
```

---

## セットアップ

### 前提
- Node.js 20 以上
- Firebase プロジェクト（Blaze プラン。Cloud Functions と外部 API 呼び出しに必要）
- Gemini API キー（[Google AI Studio](https://aistudio.google.com/apikey) で取得）

### 1. Firebase コンソールでの準備

1. Firebase プロジェクトを作成する
2. **Authentication** → 「ログイン方法」で **Google** を有効化する
3. **Firestore Database** を作成する（本番モードで可。ルールは後で反映する）
4. **Storage** を有効化する
5. 「プロジェクトの設定 → マイアプリ」でウェブアプリを追加し、設定値を控える

### 2. リポジトリのセットアップ

```bash
npm install
npm --prefix functions install
```

環境変数ファイルを作成します（いずれも `.gitignore` 済み・コミット禁止）。

```bash
Copy-Item .env.example .env
Copy-Item functions/.env.example functions/.env
Copy-Item .firebaserc.example .firebaserc
```

- `.env` — Firebase コンソールで控えたウェブアプリの設定値を記入
- `functions/.env` — `FUNCTIONS_REGION` を **Storage バケットと同じリージョン**に設定（例: `asia-northeast1`）
- `.firebaserc` — `default` に自分の Firebase プロジェクト ID を記入

### 3. Gemini API キーを Secret Manager に登録

API キーはファイルに書かず、Secret Manager で管理します。

```bash
firebase functions:secrets:set GEMINI_API_KEY
```

### 4. ローカル開発

```bash
npm run dev
```

`http://localhost:5173` で起動します。同じ Wi-Fi のスマホからは `http://<PC の IP>:5173` で実機確認できます。

> Firebase エミュレータ（`npm run emulators`）を使う場合は JDK 11 以上のインストールが必要です。
> エミュレータに接続するときは `.env` の `VITE_USE_EMULATORS=true` を設定してください。

### 5. デプロイ

```bash
firebase login
npm run build
firebase deploy
```

`firebase deploy` でセキュリティルール・Functions・Hosting がまとめて反映されます。

### 6. 認証ドメインと OAuth リダイレクト URI の設定（重要）

`.env` の `VITE_FIREBASE_AUTH_DOMAIN` は、**アプリを配信するドメインと同じ**にしてください
（例: `your-project-id.web.app`）。Firebase コンソールの既定値（`*.firebaseapp.com`）のままだと
認証がクロスドメインになり、サードパーティ Cookie を制限するブラウザ（スマホ等）では
ログイン後に何度もログイン画面へ戻されます。

既定値から変更した場合は、Google 側の OAuth クライアントにもリダイレクト URI の追加が必要です。
これを忘れると「**エラー 400: redirect_uri_mismatch**」でログインできません。

1. [Google Cloud Console の認証情報](https://console.cloud.google.com/apis/credentials) を開く
2. 「OAuth 2.0 クライアント ID」の `Web client (auto created by Google Service)` を開く
3. 「承認済みのリダイレクト URI」に次を追加して保存する（既存の URI は消さない）

```
https://<AUTH_DOMAIN>/__/auth/handler
```

反映まで数分かかることがあります。

### 7. 会計係（管理者）の設定

管理者は Firestore の `admins` コレクションで管理します。クライアントからは変更できません。

1. Firebase コンソール → Firestore Database を開く
2. `admins` コレクションに、**会計係の UID をドキュメント ID** とするドキュメントを作成する
   （UID は Authentication のユーザー一覧で確認できます）
3. 任意でフィールド（例: `name: "山田太郎"`）を追加してもかまいません

該当ユーザーが再ログインすると、下部タブに「会計」が表示されます。

---

## データベース設計（Firestore `receipts`）

| フィールド名 | 型 | 説明 |
| :--- | :--- | :--- |
| `userId` | String | 申請者の UID |
| `applicantName` | String | 申請者の名前 |
| `purpose` | String | 用途 |
| `receiptImageUrl` | String \| null | 領収書画像のダウンロード URL（Functions が書き込む） |
| `storagePath` | String | Storage 上のパス `receipts/{uid}/{receiptId}.jpg` |
| `extractedData` | Map \| null | OCR 抽出結果 |
| ├ `storeName` | String \| null | 店舗名 |
| ├ `date` | String \| null | 領収書の日付（`YYYY-MM-DD`） |
| ├ `items` | Array | 明細 `[{ name: "商品A", price: 100 }, ...]` |
| └ `totalAmount` | Number \| null | 合計金額 |
| `ocrStatus` | String | `pending` / `processing` / `done` / `failed` |
| `ocrError` | String \| null | OCR 失敗時のエラー内容 |
| `isReimbursed` | Boolean | 返金済みフラグ（初期値 `false`） |
| `reimbursedAt` | Timestamp \| null | 返金済みに変更した日時 |
| `reimbursedBy` | String \| null | 返金処理を行った会計係の UID |
| `createdAt` | Timestamp | 申請日時 |
| `updatedAt` | Timestamp \| null | 最終更新日時 |

---

## セキュリティ

- **Firestore**（[firestore.rules](firestore.rules)）
  - 一般メンバーは自分の `userId` に紐づく申請のみ読み取り可能。作成は可能
  - 本人が変更できるのは未払い申請の「用途」のみ
  - 会計係のみ全件読み取り可能。更新できるのは返金ステータス関連フィールドのみ
  - 管理者判定は `admins/{uid}` ドキュメントの有無（クライアントからは書き込み不可）
- **Storage**（[storage.rules](storage.rules)）
  - 読み取りは認証済みユーザーのみ
  - 書き込みは自分のフォルダ配下・画像ファイル・10MB までに制限。上書きは禁止
- **機密情報の扱い**
  - `.env` / `functions/.env` / サービスアカウント鍵 / `.firebaserc` は `.gitignore` 済み
  - Gemini API キーはリポジトリに置かず Secret Manager（`firebase functions:secrets:set`）で管理
  - コミット前に `git status` で意図しないファイルが含まれていないか確認してください

---

## コマンド一覧

| コマンド | 説明 |
| :--- | :--- |
| `npm run dev` | 開発サーバーを起動（LAN 公開あり） |
| `npm run build` | 型チェック + 本番ビルド |
| `npm run preview` | ビルド結果をローカルで確認 |
| `npm run lint` | 型チェックのみ |
| `npm run icons` | PWA アイコン（PNG）を再生成 |
| `npm run emulators` | Firebase エミュレータを起動（要 JDK） |
| `npm --prefix functions run build` | Cloud Functions をビルド |
| `firebase deploy --only functions` | Functions のみデプロイ |
| `firebase deploy --only hosting` | フロントエンドのみデプロイ |
| `firebase deploy --only firestore:rules,storage` | セキュリティルールのみ反映 |

---

## ディレクトリ構成

```
.
├── src/                    フロントエンド（React + TypeScript）
│   ├── components/         画面・UI コンポーネント
│   ├── hooks/useAuth.tsx   認証状態と管理者判定
│   ├── lib/                Firebase 初期化・データアクセス・画像圧縮・整形
│   ├── App.tsx             画面切り替えとタブバー
│   └── types.ts            Firestore ドキュメントの型定義
├── functions/src/          Cloud Functions（OCR 処理）
│   ├── index.ts            Storage / Firestore トリガー
│   └── gemini.ts           Gemini API 呼び出しと出力の正規化
├── public/                 PWA マニフェスト・Service Worker・アイコン
├── scripts/                PWA アイコン生成スクリプト
├── firestore.rules         Firestore セキュリティルール
├── storage.rules           Storage セキュリティルール
├── firebase.json           Firebase の各種設定
├── requirements.md         要件定義書
└── CLAUDE.md               開発の進行状況メモ
```

---

## トラブルシューティング

| 症状 | 対処 |
| :--- | :--- |
| 「セットアップが必要です」と表示される | `.env` が未作成か値が未入力です。作成後に開発サーバーを再起動してください |
| OCR が「AI 解析待ち」のまま進まない | Functions が未デプロイの可能性があります。`firebase deploy --only functions` を実行し、`firebase functions:log` を確認してください |
| OCR が「解析失敗」になる | `GEMINI_API_KEY` が未設定、または API の割り当て超過の可能性があります |
| Functions のデプロイでリージョンエラーになる | `functions/.env` の `FUNCTIONS_REGION` を Storage バケットと同じリージョンにしてください |
| 「会計」タブが表示されない | `admins/{uid}` ドキュメントを作成し、再ログインしてください |
| ログインのポップアップが開かない | ポップアップがブロックされた場合は自動的にリダイレクト方式に切り替わります。ブラウザの設定も確認してください |
| ログインしても何度もログイン画面に戻される | `VITE_FIREBASE_AUTH_DOMAIN` が配信ドメインと異なります。「6. 認証ドメインと OAuth リダイレクト URI の設定」を確認してください |
| 「エラー 400: redirect_uri_mismatch」と表示される | OAuth クライアントに `https://<AUTH_DOMAIN>/__/auth/handler` が登録されていません。同じく手順 6 を参照してください |
