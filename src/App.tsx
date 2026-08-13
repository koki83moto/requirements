import { useEffect, useState } from 'react';

import { AdminView } from './components/AdminView';
import { HistoryView } from './components/HistoryView';
import { LoginView } from './components/LoginView';
import { SetupNotice } from './components/SetupNotice';
import { SubmitView } from './components/SubmitView';
import { useAuth } from './hooks/useAuth';
import { isConfigured, missingEnvKeys } from './lib/firebase';

type View = 'submit' | 'history' | 'admin';

function initialView(): View {
  // PWA のショートカット（?view=submit / ?view=history）に対応する
  const param = new URLSearchParams(window.location.search).get('view');
  return param === 'history' || param === 'admin' ? param : 'submit';
}

function useOnlineStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export default function App() {
  const { user, isAdmin, loading, error, signIn, signOut } = useAuth();
  const [view, setView] = useState<View>(initialView);
  const [toast, setToast] = useState<string | null>(null);
  const online = useOnlineStatus();

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 会計係の権限が外れた状態で管理タブに留まらないようにする
  useEffect(() => {
    if (view === 'admin' && !isAdmin) setView('submit');
  }, [view, isAdmin]);

  if (!isConfigured) return <SetupNotice missingKeys={missingEnvKeys} />;

  if (loading) {
    return (
      <main className="splash">
        <span className="spinner spinner-lg" aria-hidden />
        <p>読み込み中…</p>
      </main>
    );
  }

  if (!user) return <LoginView onSignIn={signIn} error={error} />;

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <h1 className="app-title">領収書精算管理</h1>
          <div className="user-chip">
            {user.photoURL && <img src={user.photoURL} alt="" width={28} height={28} />}
            <span className="user-name">{user.displayName ?? user.email}</span>
            {isAdmin && <span className="badge badge-admin">会計係</span>}
            <button type="button" className="btn btn-ghost btn-sm" onClick={signOut}>
              ログアウト
            </button>
          </div>
        </div>
      </header>

      {!online && <p className="offline-bar">オフラインです。通信が回復すると同期されます。</p>}

      <main className="app-main">
        {view === 'submit' && (
          <SubmitView
            user={user}
            onSubmitted={() => {
              setToast('申請しました。AI が領収書を解析しています。');
              setView('history');
            }}
          />
        )}
        {view === 'history' && <HistoryView user={user} />}
        {view === 'admin' && isAdmin && <AdminView user={user} />}
      </main>

      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}

      <nav className="tabbar" aria-label="メインメニュー">
        <button
          type="button"
          className={`tab ${view === 'submit' ? 'is-active' : ''}`}
          onClick={() => setView('submit')}
          aria-current={view === 'submit'}
        >
          <span aria-hidden>📷</span>申請
        </button>
        <button
          type="button"
          className={`tab ${view === 'history' ? 'is-active' : ''}`}
          onClick={() => setView('history')}
          aria-current={view === 'history'}
        >
          <span aria-hidden>🧾</span>履歴
        </button>
        {isAdmin && (
          <button
            type="button"
            className={`tab ${view === 'admin' ? 'is-active' : ''}`}
            onClick={() => setView('admin')}
            aria-current={view === 'admin'}
          >
            <span aria-hidden>💰</span>会計
          </button>
        )}
      </nav>
    </div>
  );
}
