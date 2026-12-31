// 수행일지 — 최소 서비스 워커 (네트워크 우선, 실패할 때만 캐시)
// 파일이 바뀌면 마지막 버전 숫자만 올리면 됩니다.
const CACHE = 'sr-practice-v25';
const ASSETS = [
  './', './index.html', './style.css?v=24', './config.js', './calc.js?v=24', './store.js', './app.js?v=24',
  './data/lunar.js', './data/texts.js?v=12', './data/mn10.js?v=24', './data/sutras.js?v=16', './data/chants.js?v=16',
  './manifest.webmanifest?v=24', './fonts/Seokbo.ttf?v=23', './favicon.ico',
  './icons/favicon-32.png', './icons/favicon-64.png', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 날씨 API·Supabase 등 바깥 요청은 그대로 통과

  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
