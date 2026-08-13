import { useEffect } from 'react';

interface Props {
  url: string;
  caption?: string;
  onClose: () => void;
}

/** 領収書画像の全画面ビューア */
export function ImageViewer({ url, caption, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="領収書画像" onClick={onClose}>
      <div className="viewer-inner" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt={caption ?? '領収書'} />
        <div className="viewer-bar">
          {caption && <span className="viewer-caption">{caption}</span>}
          <a className="btn btn-ghost" href={url} target="_blank" rel="noreferrer">
            原寸で開く
          </a>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
