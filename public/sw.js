/* =====================================================================
 * Service Worker
 *  - アプリシェル（HTML/JS/CSS）を stale-while-revalidate でキャッシュし、
 *    オフラインでも起動できるようにする。
 *  - Firebase API / Storage への通信はキャッシュせず常にネットワークを使う
 *    （リアルタイム性と認証の整合性を保つため）。
 * ===================================================================== */

const CACHE_VERSION = 'v1';
const CACHE_NAME = `receipt-manager-${CACHE_VERSION}`;

// インストール時に最低限プリキャッシュしておくもの
const PRECACHE_URLS = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg'];

// キャッシュ対象外にするホスト（認証・DB・ストレージ・OCR）
const NETWORK_ONLY_HOSTS = [
  'firestore.googleapis.com',
  'firebasestorage.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'www.googleapis.com',
  'apis.google.com',
  'accounts.google.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (NETWORK_ONLY_HOSTS.some((host) => url.hostname.endsWith(host))) return;
  if (url.origin !== self.location.origin) return;

  // ページ遷移（ナビゲーション）はネットワーク優先 → 失敗時にキャッシュ済みシェルを返す
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || Response.error())),
    );
    return;
  }

  // 静的アセットは stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
