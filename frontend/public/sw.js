/**
 * Service Worker chuẩn PWA cho Kindexa (An toàn cho dữ liệu thời gian thực).
 *
 * Nguyên tắc:
 * - TUYỆT ĐỐI KHÔNG cache các request `/api/` hoặc luồng SSE `/live-stream` để đảm bảo số liệu
 *   điểm danh, học phí, chấm công và bếp ăn luôn mới 100% từ máy chủ.
 * - Dùng chiến lược Network-First cho trang HTML chính để nhận ngay bản cập nhật mới sau mỗi lần deploy,
 *   chỉ dùng bản lưu tạm khi thiết bị mất mạng hoàn toàn.
 */

const CACHE_NAME = 'kindexa-pwa-shell-v1';
const SHELL_ASSETS = [
  '/',
  '/site.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.includes('live-stream')) return;

  // Network-first cho navigation & app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/', clone)).catch(() => {});
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Cache-first có cập nhật nền cho icon & manifest tĩnh
  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const netFetch = fetch(request)
          .then((res) => {
            caches.open(CACHE_NAME).then((cache) => cache.put(request, res.clone())).catch(() => {});
            return res;
          })
          .catch(() => cached);
        return cached || netFetch;
      })
    );
  }
});

