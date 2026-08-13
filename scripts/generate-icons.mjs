/**
 * PWA 用の PNG アイコンを外部依存なしで生成するスクリプト。
 *   実行: npm run icons
 * public/icons/ に icon-192.png / icon-512.png / icon-maskable-512.png を出力する。
 * （デザインは public/icons/icon.svg と同じ「青地に白い領収書」）
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

/** CRC32（PNG のチャンク検証用） */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([len, typeAndData, crc]);
}

/** RGBA ピクセル配列を PNG バッファに変換する */
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter type: None
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * アイコンを描画する。
 * @param {number} size 出力サイズ(px)
 * @param {boolean} maskable true なら角丸なしの全面塗り（セーフゾーン考慮で図柄を縮小）
 */
function drawIcon(size, maskable) {
  const px = Buffer.alloc(size * size * 4);
  const s = size / 512; // 512 基準の座標系からのスケール
  const radius = maskable ? 0 : 112 * s;
  const contentScale = maskable ? 0.72 : 1; // maskable はセーフゾーン(内側80%)に収める
  const cx = size / 2;

  // 512 座標系での図形定義
  const paper = { x: 128, y: 96, w: 256, h: 320, r: 16 };
  const lines = [
    { x: 176, y: 160, w: 160, h: 24, alpha: 1 },
    { x: 176, y: 216, w: 160, h: 20, alpha: 0.55 },
    { x: 176, y: 264, w: 112, h: 20, alpha: 0.55 },
    { x: 176, y: 316, w: 160, h: 26, alpha: 1 },
  ];

  const inRoundRect = (x, y, r) => {
    const { x: rx, y: ry, w, h } = r;
    if (x < rx || x > rx + w || y < ry || y > ry + h) return false;
    const cr = r.r ?? 0;
    const dx = Math.max(rx + cr - x, 0, x - (rx + w - cr));
    const dy = Math.max(ry + cr - y, 0, y - (ry + h - cr));
    return dx * dx + dy * dy <= cr * cr || dx === 0 || dy === 0;
  };

  // 領収書下端のギザギザ（三角波）
  const zigzag = (x) => {
    const period = 64;
    const amp = 18;
    const t = ((x - paper.x) % period) / period;
    return paper.y + paper.h - amp + Math.abs(t - 0.5) * 2 * amp;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;

      // --- 背景（角丸 + 斜めグラデーション） ---
      const insideBg =
        radius === 0 ||
        inRoundRect(x, y, { x: 0, y: 0, w: size - 1, h: size - 1, r: radius });
      if (!insideBg) {
        px[i] = px[i + 1] = px[i + 2] = px[i + 3] = 0;
        continue;
      }
      const t = clamp01((x / size + y / size) / 2);
      px[i] = Math.round(lerp(0x2f, 0x1f, t));
      px[i + 1] = Math.round(lerp(0x81, 0x4f, t));
      px[i + 2] = Math.round(lerp(0xf7, 0xbf, t));
      px[i + 3] = 255;

      // --- 図柄（512 座標系へ逆変換） ---
      const ux = (x - cx) / (s * contentScale) + 256;
      const uy = (y - cx) / (s * contentScale) + 256;

      const onPaper =
        ux >= paper.x &&
        ux <= paper.x + paper.w &&
        uy >= paper.y &&
        uy <= zigzag(ux) &&
        inRoundRect(ux, Math.min(uy, paper.y + paper.h - 20), {
          x: paper.x,
          y: paper.y,
          w: paper.w,
          h: paper.h - 20,
          r: paper.r,
        });

      if (!onPaper) continue;

      px[i] = px[i + 1] = px[i + 2] = 255;

      for (const ln of lines) {
        if (ux >= ln.x && ux <= ln.x + ln.w && uy >= ln.y && uy <= ln.y + ln.h) {
          px[i] = Math.round(lerp(255, 0x1f, ln.alpha));
          px[i + 1] = Math.round(lerp(255, 0x4f, ln.alpha));
          px[i + 2] = Math.round(lerp(255, 0xbf, ln.alpha));
        }
      }
    }
  }
  return encodePng(size, size, px);
}

mkdirSync(OUT_DIR, { recursive: true });
const targets = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
];
for (const [name, size, maskable] of targets) {
  writeFileSync(join(OUT_DIR, name), drawIcon(size, maskable));
  console.log(`generated: public/icons/${name} (${size}x${size})`);
}
