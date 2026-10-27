# CLAUDE.md — 開発コンテキスト / 進行状況メモ

> このファイルは Claude Code がコンテキストをクリアした後でも作業を再開できるようにするための
> 進行状況の記録です。**作業を進めたら「進行状況」と「次にやること」を更新してください。**
>
> 最終更新: 2026-08-13

---

## 1. プロジェクト概要

サークル会計向けの **領収書精算管理アプリ（PWA）**。
スマホで領収書を撮影 → Cloud Storage にアップロード → Cloud Functions が Gemini API で OCR →
Firestore に保存 → 会計係が返金ステータスを更新、という流れ。

- 要件定義: [requirements.md](requirements.md)（**仕様の一次情報。変更前に必ず確認する**）
- 利用者向けの説明・セットアップ手順: [README.md](README.md)
- 作業ディレクトリ: `C:\Users\kouki\receipt-reimbursement`（Windows / PowerShell）
- **本番環境**: Firebase プロジェクト `receipt-manager-circle`（Blaze プラン）
  公開 URL: https://receipt-manager-circle.web.app
  Firestore / Storage リージョン: `asia-northeast1`（東京）

> 補足: ユーザーからの初回依頼文には「履歴書管理アプリ」とあったが、requirements.md の内容は
> 領収書精算管理アプリであるため、要件定義書を正として実装している。

---

## 2. 技術スタックと選定理由

| 項目 | 選定 | 理由 |
| :--- | :--- | :--- |
| フロント | React 18 + TypeScript + Vite | 要件で「Claude に最適なものを選択させる」とあり、状態管理が必要な画面（申請・履歴・管理）が複数あるため素の JS より保守しやすい。Vite は起動・ビルドが速い |
| 状態管理 | React 標準（Context + hooks） | 画面数が少なく外部ライブラリ不要 |
| PWA | 手書きの `manifest.webmanifest` + `public/sw.js` | `vite-plugin-pwa` を入れずに依存を最小化。SW は本番ビルドでのみ登録 |
| Functions | 第 2 世代 / Node.js 20 / TypeScript | `onObjectFinalized` で Storage トリガー。パラメータ・シークレット管理が第 2 世代の方が扱いやすい |
| Gemini 呼び出し | SDK ではなく REST を `fetch` | 依存追加なし。`responseSchema` で JSON 構造化出力を強制 |
| アイコン生成 | `scripts/generate-icons.mjs`（zlib で PNG を自作） | 画像ライブラリへの依存を避けるため |

---

## 3. ディレクトリと主要ファイル

```
src/
  main.tsx                  エントリ / SW 登録（本番のみ）
  App.tsx                   認証分岐・タブ切替（submit / history / admin）・オフライン表示
  types.ts                  Receipt など Firestore ドキュメントの型
  hooks/useAuth.tsx         認証状態 + 管理者判定（admins/{uid} の存在で判定）
  lib/firebase.ts           Firebase 初期化。env 未設定を検知して isConfigured を公開
  lib/receipts.ts           Firestore/Storage アクセス層（購読・作成・更新・削除）
  lib/image.ts              端末内での画像圧縮（長辺 1600px / JPEG 0.82）
  lib/format.ts             金額・日時の表示整形
  components/
    SubmitView.tsx          撮影・プレビュー・用途入力・アップロード進捗
    HistoryView.tsx         自分の申請一覧（用途修正・取り下げ）
    AdminView.tsx           全申請一覧（検索・絞り込み・返金トグル・申請者別内訳）
    ReceiptCard.tsx         申請カード（共通）
    SummaryBar.tsx          集計・フィルタタブ（applyStatusFilter もここ）
    ImageViewer.tsx         画像の全画面表示
    LoginView.tsx           Google ログイン画面
    SetupNotice.tsx         .env 未設定時の案内
  styles.css                全スタイル（CSS 変数 / ダークモード / セーフエリア対応）

functions/src/
  index.ts                  processReceiptImage（Storage トリガー）/ cleanupReceiptImage（削除連動）
  gemini.ts                 プロンプト・responseSchema・出力の正規化

firestore.rules / storage.rules / firestore.indexes.json / firebase.json
public/  manifest.webmanifest, sw.js, icons/
scripts/generate-icons.mjs
```

---

## 4. 設計上の重要な判断（変更時は要注意）

1. **ドキュメント ID を先に採番する**
   `lib/receipts.ts` の `createReceipt` は `doc(collection(db,'receipts'))` で ID を先に確定し、
   Storage パスを `receipts/{uid}/{receiptId}.jpg` に固定する。
   これにより Functions が `metadata.receiptId` からドキュメントを一意に特定できる。
   Firestore ドキュメント作成 →（失敗時はロールバック削除）→ 画像アップロードの順。

2. **OCR の冪等性**
   `processReceiptImage` は `ocrStatus` が `done` / `processing` の場合はスキップする。
   重複イベントで Gemini を二重に呼ばない（＝二重課金しない）ための保護。

3. **画像 URL の二系統**
   正式には Functions が `receiptImageUrl`（Storage のダウンロードトークン付き URL）を書き込む。
   まだ書かれていない間は、クライアントが `resolveImageUrl()` で `getDownloadURL` にフォールバックする。
   → Functions 未デプロイでもサムネイルは表示される。

4. **管理者（会計係）の識別**
   `admins/{uid}` ドキュメントの存在で判定。クライアントからは自分のドキュメントの `get` のみ許可し、
   `list` / 書き込みは全面禁止。カスタムクレームではなくこの方式にしたのは、
   Firebase コンソールから追加・削除でき、運用に Admin SDK スクリプトが不要なため。

5. **ルールでの更新フィールド制限**
   会計係は `isReimbursed` / `reimbursedAt` / `reimbursedBy` / `updatedAt` のみ更新可。
   本人は未払い申請の `purpose` / `updatedAt` のみ更新可。
   → `lib/receipts.ts` の更新処理を変更する場合は `firestore.rules` の `hasOnly([...])` も必ず同時に更新する。

6. **`FUNCTIONS_REGION` は Storage バケットと同じリージョンにする**
   第 2 世代の Storage トリガーは Eventarc の制約でリージョンが一致していないとデプロイに失敗する。
   `functions/.env` の `FUNCTIONS_REGION` で設定（デフォルト `us-central1`）。

7. **`authDomain` は配信ドメインと一致させる（OAuth リダイレクト URI の追加が必須）**
   既定値 `*.firebaseapp.com` のまま `*.web.app` で配信すると認証がクロスドメインになり、
   サードパーティ Cookie を制限するブラウザでリダイレクト認証の結果が失われ、
   ログイン画面に戻り続ける（実機で発生を確認）。
   `VITE_FIREBASE_AUTH_DOMAIN` を配信ドメインにすることで同一オリジン化して解決した。
   ただしこの変更だけでは `redirect_uri_mismatch` になるため、Google Cloud Console の
   OAuth クライアント（Web client (auto created by Google Service)）の
   「承認済みのリダイレクト URI」に `https://<AUTH_DOMAIN>/__/auth/handler` を追加する必要がある。

8. **Gemini モデル名は固定しすぎない**
   `gemini-2.5-flash` は「新規プロジェクトのユーザーには提供されない」404 エラーで実機テスト時に失敗した
   （今回のように後から作った Firebase プロジェクトは新規ユーザー扱いになりうる）。
   `functions/.env` の `GEMINI_MODEL` で切り替えられるようにしてあるので、404 が出たら
   https://ai.google.dev/gemini-api/docs/models で現行モデルを確認して差し替える。
   2026-08-13 時点では `gemini-3.5-flash` を使用。

9. **`onObjectFinalized` にはバケット名を明示的に渡す**
   バケット省略時は `process.env.FIREBASE_CONFIG` から解決しようとするが、`firebase deploy` の
   ソース解析フェーズでこれが解決できず `Cannot determine backend specification. Timeout after 10000`
   でデプロイが失敗する事象を確認した。`functions/.env` の `STORAGE_BUCKET` を
   `defineString` で読み込み、`onObjectFinalized({ bucket: storageBucket, ... })` のように
   明示的に指定することで回避している。

---

## 5. 進行状況

### 完了済み ✅

- [x] 要件定義書の読み込みと技術選定
- [x] プロジェクト雛形（Vite + React + TS）・ビルド設定
- [x] `.gitignore` / `.env.example` / `functions/.env.example` / `.firebaserc.example`
- [x] Firebase 初期化と未設定時のセットアップ案内画面
- [x] Google ログイン（ポップアップ → 失敗時リダイレクトのフォールバック付き）
- [x] 撮影・プレビュー・端末内圧縮・アップロード（進捗表示）
- [x] 申請履歴（リアルタイム購読 / 集計 / 絞り込み / 用途修正 / 取り下げ）
- [x] 会計係画面（全件表示 / 検索 / 返金トグル / 申請者別未払い内訳）
- [x] Cloud Functions: Gemini OCR + Firestore 書き戻し、削除連動の画像クリーンアップ
- [x] Firestore / Storage セキュリティルール、複合インデックス定義
- [x] PWA（manifest / Service Worker / アイコン生成スクリプト）
- [x] README.md / CLAUDE.md
- [x] 検証: `npm run build` 成功、`npm --prefix functions run build` 成功
- [x] 検証: 開発サーバー起動 → セットアップ案内画面とログイン画面の描画をブラウザで確認（コンソールエラーなし）
- [x] **本番 Firebase プロジェクトの構築・デプロイ完了**（プロジェクト ID: `receipt-manager-circle`）
      Blaze プラン / Firestore（asia-northeast1）/ Storage（asia-northeast1）/
      Google ログイン / Secret Manager（`GEMINI_API_KEY`）/ Functions 2本 / Hosting すべて反映済み
      公開 URL: https://receipt-manager-circle.web.app
- [x] 会計係権限の付与（`admins/{uid}`）まで実施し、会計タブの表示を確認
- [x] **実機での疎通確認**: ログイン → 申請（撮影 or ライブラリ選択）→ OCR（Gemini 3.5 Flash）→
      履歴表示 → 返金ステータス更新まで一連の動作を確認済み
- [x] 写真追加を単一ボタンに統一（`capture` 属性を付けず、OS 標準の選択メニュー＝撮影・ライブラリ・ファイルに委ねる）。
      `capture="environment"` を付けるとカメラ起動不可の端末でライブラリ選択が出なくなるため付けない
- [x] git への初回コミット・プッシュ、`feat/receipt-manager-app` を `main` へ fast-forward マージ・push 済み
- [x] GitHub リポジトリ名を `requirements` → `receipt-reimbursement` に変更
      （https://github.com/koki83moto/receipt-reimbursement 。旧 URL は自動リダイレクト）
      ローカルのフォルダ名も `C:\Users\kouki\receipt-reimbursement` に変更済み

### 未検証・未実施（次にやること） ⏳

- [ ] **エミュレータでのルール検証** — ローカルに JDK が入っていないため未実施
      （`npm run emulators` には JDK 11+ が必要）
- [ ] Gemini の実画像に対する抽出精度の継続確認とプロンプト調整（`functions/src/gemini.ts` の `PROMPT`）
      → 1件は実機で成功を確認済みだが、多様な形式の領収書での精度検証は未実施
- [ ] サークルの他メンバーへの展開・複数人での動作確認

### 既知の制約 / 今後の検討事項

- 一覧の取得件数は本人 200 件 / 会計係 500 件で頭打ち（ページネーション未実装）
- CSV エクスポートや月次集計は未実装（要件外）
- OCR の再実行（リトライ）UI は未実装。失敗時は申請を取り下げて再申請する運用
- Service Worker はアプリシェルのキャッシュのみ。オフライン申請のキューイングは未対応

---

## 6. 作業時の約束ごと

- **コード・UI 文言・コメントは日本語**（利用者がサークルメンバーのため）
- 変更後は必ず `npm run build`（型チェック込み）と `npm --prefix functions run build` を通す
- `.env` / `functions/.env` / `.firebaserc` / サービスアカウント鍵は**絶対にコミットしない**
  （`.gitignore` 済み。`git status` で確認する習慣をつける）
- API キー・シークレットをコードに直書きしない（Secret Manager を使う）
- スタイルは `src/styles.css` に集約（CSS-in-JS やフレームワークは導入していない）
- モバイル前提: タップ領域は最小 44px、入力欄のフォントは 16px 以上（iOS の自動ズーム防止）

---

## 7. よく使うコマンド（PowerShell）

```powershell
npm run dev                          # 開発サーバー
npm run build                        # 型チェック + 本番ビルド
npm --prefix functions run build     # Functions のビルド
firebase deploy                      # 全体デプロイ
firebase functions:log               # Functions のログ確認
firebase functions:secrets:set GEMINI_API_KEY   # Gemini API キーの登録
```

> 注意: `npm --prefix functions install` は npm の仕様でルートパッケージを
> 自己依存として追加してしまうことがある。`functions` 内での install は
> `Push-Location functions; npm install; Pop-Location` を使うこと。
