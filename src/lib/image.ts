/**
 * 端末内で画像を縮小・JPEG 再エンコードしてから
 * アップロードすることで通信量とストレージ使用量を削減する。
 */

const MAX_EDGE = 1600; // 長辺の最大ピクセル数（OCR の可読性を保てる範囲）
const QUALITY = 0.82;

export interface CompressResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      // EXIF の回転情報を反映させる（スマホの縦横が崩れないように）
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* 未対応ブラウザは <img> にフォールバック */
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('画像を読み込めませんでした'));
    };
    img.src = url;
  });
}

/** 画像を長辺 1600px 以内の JPEG に変換する。失敗時は元ファイルをそのまま返す。 */
export async function compressImage(file: File): Promise<CompressResult> {
  const fallback: CompressResult = {
    file,
    originalSize: file.size,
    compressedSize: file.size,
    width: 0,
    height: 0,
  };

  try {
    const source = await loadBitmap(file);
    const srcW = 'width' in source ? source.width : 0;
    const srcH = 'height' in source ? source.height : 0;
    if (!srcW || !srcH) return fallback;

    const scale = Math.min(1, MAX_EDGE / Math.max(srcW, srcH));
    const width = Math.round(srcW * scale);
    const height = Math.round(srcH * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
    if ('close' in source) source.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', QUALITY),
    );
    if (!blob) return fallback;

    // 圧縮したのに大きくなる場合（元が高圧縮 JPEG 等）は元ファイルを使う
    if (blob.size >= file.size) return { ...fallback, width, height };

    return {
      file: new File([blob], 'receipt.jpg', { type: 'image/jpeg' }),
      originalSize: file.size,
      compressedSize: blob.size,
      width,
      height,
    };
  } catch {
    return fallback;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
