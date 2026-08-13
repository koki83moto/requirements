/** .env が未設定のときに表示するセットアップ手順の案内 */
export function SetupNotice({ missingKeys }: { missingKeys: readonly string[] }) {
  return (
    <main className="login">
      <div className="login-card setup-card">
        <h1>セットアップが必要です</h1>
        <p className="login-lead">Firebase の接続設定が読み込めませんでした。</p>

        <ol className="setup-steps">
          <li>
            <code>.env.example</code> をコピーして <code>.env</code> を作成する
            <pre>Copy-Item .env.example .env</pre>
          </li>
          <li>
            Firebase コンソールの「プロジェクトの設定 → マイアプリ」に表示される値を
            <code>.env</code> に貼り付ける
          </li>
          <li>
            開発サーバーを再起動する
            <pre>npm run dev</pre>
          </li>
        </ol>

        <p className="setup-missing">
          未設定の項目:
          <br />
          {missingKeys.map((key) => (
            <code key={key}>{key}</code>
          ))}
        </p>
      </div>
    </main>
  );
}
