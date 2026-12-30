// 오프라인용 서비스 워커. 앱 파일을 버전별 캐시에 미리 담고, 새 버전은 사용자가 '업데이트'를 누르면 교체한다.
// 파일을 고친 뒤 `npm run stamp`를 실행하면 VERSION이 갱신된다(테스트가 누락을 잡아 준다).
const PREFIX = 'asset-sim-planner-';
const VERSION = '9ed447259a7c';
const CACHE = PREFIX + VERSION;
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/style.css', './vendor/chart.umd.min.js',
  './js/app.js', './js/charts.js', './js/csv.js', './js/engine.js', './js/format.js', './js/model.js',
  './js/state.js', './js/store.js', './js/ui.js',
  './js/views/actuals.js', './js/views/common.js', './js/views/dashboard.js', './js/views/onboarding.js',
  './js/views/plan.js', './js/views/scenarios.js', './js/views/settings.js', './js/views/table.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // 이 앱의 이전 캐시만 지운다. 같은 도메인의 다른 앱 캐시는 건드리지 않는다.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    return hit ?? fetch(e.request);
  })());
});
