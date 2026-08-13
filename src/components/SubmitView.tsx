import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';

import { compressImage, formatBytes } from '../lib/image';
import { createReceipt } from '../lib/receipts';

interface Props {
  user: User;
  onSubmitted: () => void;
}

interface Picked {
  file: File;
  previewUrl: string;
  originalSize: number;
  compressedSize: number;
}

export function SubmitView({ user, onSubmitted }: Props) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [applicantName, setApplicantName] = useState(user.displayName ?? '');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // プレビュー用の Object URL を確実に解放する
  useEffect(() => {
    return () => {
      if (picked) URL.revokeObjectURL(picked.previewUrl);
    };
  }, [picked]);

  async function handlePick(fileList: FileList | null) {
    const original = fileList?.[0];
    if (!original) return;
    setError(null);

    if (!original.type.startsWith('image/')) {
      setError('画像ファイルを選択してください。');
      return;
    }

    setPreparing(true);
    try {
      const result = await compressImage(original);
      if (result.file.size > 10 * 1024 * 1024) {
        setError('画像サイズが大きすぎます（10MB まで）。');
        return;
      }
      setPicked((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return {
          file: result.file,
          previewUrl: URL.createObjectURL(result.file),
          originalSize: result.originalSize,
          compressedSize: result.compressedSize,
        };
      });
    } finally {
      setPreparing(false);
    }
  }

  function reset() {
    setPicked((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setPurpose('');
    setProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!picked) {
      setError('領収書の写真を撮影または選択してください。');
      return;
    }
    if (!purpose.trim()) {
      setError('用途を入力してください。');
      return;
    }
    if (!applicantName.trim()) {
      setError('申請者名を入力してください。');
      return;
    }

    setProgress(0);
    try {
      await createReceipt({
        user,
        applicantName,
        purpose,
        file: picked.file,
        onProgress: setProgress,
      });
      reset();
      onSubmitted();
    } catch (err) {
      console.error(err);
      setError('アップロードに失敗しました。通信環境を確認して再度お試しください。');
      setProgress(null);
    }
  }

  const uploading = progress !== null;

  return (
    <section className="view">
      <h2 className="view-title">領収書を申請する</h2>
      <p className="view-lead">
        写真を撮ってアップロードすると、AI が店舗名・日付・金額を自動で読み取ります。
      </p>

      <form className="card form" onSubmit={handleSubmit}>
        <div className="field">
          <span className="field-label">領収書の写真</span>

          {picked ? (
            <div className="preview">
              <img src={picked.previewUrl} alt="撮影した領収書のプレビュー" />
              <div className="preview-info">
                <span>
                  {formatBytes(picked.compressedSize)}
                  {picked.compressedSize < picked.originalSize && (
                    <em className="muted">（{formatBytes(picked.originalSize)} から圧縮）</em>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={reset}
                  disabled={uploading}
                >
                  撮り直す
                </button>
              </div>
            </div>
          ) : (
            <label className={`camera-drop ${preparing ? 'is-busy' : ''}`}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => handlePick(e.target.files)}
                disabled={preparing || uploading}
              />
              <span className="camera-icon" aria-hidden>
                📷
              </span>
              <span className="camera-text">
                {preparing ? '画像を準備しています…' : 'タップしてカメラを起動'}
              </span>
              <span className="camera-sub">写真ライブラリからも選べます</span>
            </label>
          )}
        </div>

        <label className="field">
          <span className="field-label">用途</span>
          <input
            type="text"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="例: 新歓コンパの飲み物代"
            maxLength={200}
            required
            disabled={uploading}
          />
        </label>

        <label className="field">
          <span className="field-label">申請者名</span>
          <input
            type="text"
            value={applicantName}
            onChange={(e) => setApplicantName(e.target.value)}
            placeholder="山田 太郎"
            maxLength={50}
            required
            disabled={uploading}
          />
          <span className="field-hint">ログイン情報から自動入力されます（変更可）</span>
        </label>

        {error && <p className="alert alert-error">{error}</p>}

        {uploading && (
          <div className="progress" role="status" aria-live="polite">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span className="progress-text">アップロード中… {progress}%</span>
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={uploading || preparing}>
          {uploading ? '送信中…' : 'この内容で申請する'}
        </button>
      </form>
    </section>
  );
}
