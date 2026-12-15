// 오프라인 실행용 서비스워커: 인터넷이 되면 항상 서버에서 최신 파일을 확인(no-cache), 안 되면 저장된 파일로 실행
// (style.css?v=… 처럼 버전 꼬리표가 붙어도 파일 하나로 저장)
const CACHE = 'jeongsan-v5';
const ASSETS = ['./', './index.html', './app.js', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png', './html2canvas.min.js', './xlsx.full.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => { const cp = r.clone(); if (r.ok) caches.open(CACHE).then(c => c.put(u.search ? u.origin + u.pathname : e.request, cp)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
