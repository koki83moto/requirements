import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';

import { auth, googleProvider, isConfigured } from '../lib/firebase';
import { checkIsAdmin } from '../lib/receipts';

interface AuthState {
  user: User | null;
  /** 会計係（管理者）かどうか */
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // Firebase 未設定のときは認証を初期化せず、セットアップ案内画面に委ねる
  const [loading, setLoading] = useState(isConfigured);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;

    // ポップアップがブロックされた端末ではリダイレクト方式にフォールバックするため、
    // 起動時にリダイレクト結果を回収しておく。
    getRedirectResult(auth).catch(() => undefined);

    return onAuthStateChanged(
      auth,
      async (nextUser) => {
        setUser(nextUser);
        setIsAdmin(nextUser ? await checkIsAdmin(nextUser.uid) : false);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
  }, []);

  const signIn = useCallback(async () => {
    if (!isConfigured) return;
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      setError('ログインに失敗しました。時間をおいて再度お試しください。');
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!isConfigured) return;
    await fbSignOut(auth);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, isAdmin, loading, error, signIn, signOut }),
    [user, isAdmin, loading, error, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}
