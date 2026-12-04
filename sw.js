/* RadContam Lab 서비스 워커 — 한 번 접속한 뒤에는 통신이 끊겨도 통합 홈·계산기·안내서가 열리게 한다.
   온라인이면 항상 서버의 최신본을 쓰고(network-first), 실패하거나 4초 안에 응답이 없을 때만 저장본을 쓴다.
   지침서(guide/, 암호화본)는 저장하지도 가로채지도 않는다. 이 파일은 tools/build.mjs 가 만든다. */
const CACHE = 'radcontam-2.1-513cf6523d82';
const SHELL = ['index.html', 'lab/index.html', 'lab/manual.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const abs = rel => new URL(rel, self.registration.scope).href;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(rel => fetch(new Request(abs(rel), { cache: 'reload' })).then(r => { if (r.ok) return c.put(abs(rel), r); })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('radcontam-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url), scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  let rel = url.pathname.slice(scope.pathname.length);
  if (rel.startsWith('guide/')) return;
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  if (!SHELL.includes(rel)) return;
  const key = abs(rel);
  const net = fetch(req).then(res => { if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; });
  const slow = new Promise((_, reject) => setTimeout(reject, 4000));
  e.respondWith(Promise.race([net, slow]).catch(() => caches.match(key).then(hit => hit || net)));
});
