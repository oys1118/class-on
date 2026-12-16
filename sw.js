/*
 * CLASS ON 서비스 워커: 앱 화면(프로그램 파일)만 저장해 인터넷이 끊겨도 열리게 한다.
 * 학생 자료는 여기서 다루지 않는다(브라우저 저장소 IndexedDB에만 있음).
 * 다른 주소(나이스 등)로 가는 요청은 건드리지 않는다.
 */
// 배포용으로 만들 때(npm run build) 뒤에 만든 시각이 저절로 붙는다(vite.config.ts).
// 이름이 바뀌면 화면에 '새 버전' 안내가 뜨고, 지난 버전 파일이 정리된다
const CACHE = 'class-on-shell-20261216013807'
const SHELL = ['./', './index.html', './manifest.webmanifest', './favicon.svg', './icon-192.png', './icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('class-on-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// 화면에서 '새로고침' 버튼을 누르면 새 버전으로 바꾼다
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
  // 처음 열 때 이미 받은 화면 파일 목록을 받아 저장한다(같은 주소의 /assets/ 파일만)
  if (event.data && event.data.type === 'cache-urls' && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((u) => {
      try {
        const url = new URL(u)
        return url.origin === self.location.origin && url.pathname.includes('/assets/')
      } catch {
        return false
      }
    })
    event.waitUntil(
      caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.match(u).then((hit) => hit || c.add(u).catch(() => {}))))),
    )
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // 첫 화면(index.html): 인터넷이 되면 새 것을, 안 되면 저장해 둔 것을
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put('./index.html', copy))
          }
          return res
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    )
    return
  }

  // 나머지 파일(이름에 버전이 들어 있음): 저장해 둔 것을 먼저
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
