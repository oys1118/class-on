/*
 * CLASS ON 서비스 워커: 앱 화면(프로그램 파일)만 저장해 인터넷이 끊겨도 열리게 한다.
 * 담임 화면(index.html)과 학생 화면(student.html)을 따로 저장해, 서로 덮어쓰지 않는다.
 * 학생 자료는 여기서 다루지 않는다(브라우저 저장소 IndexedDB에만 있고, 여기서는 건드리지 않는다).
 * 다른 주소(나이스, 우체통 서버 등)로 가는 요청은 건드리지 않는다.
 */
/** 파일 이름에 버전이 들어 있어 이름이 같으면 내용도 같다. 그래서 요청 머리말(Vary)은 따지지 않고 찾는다 */
const ANY = { ignoreVary: true }

// 배포용으로 만들 때(npm run build) 뒤에 만든 시각이 저절로 붙는다(vite.config.ts).
// 이름이 바뀌면 화면에 '새 버전' 안내가 뜨고, 지난 버전 파일이 정리된다
const CACHE = 'class-on-shell-20261221003704'

/** 두 입구. 주소 → 저장 이름 */
const PAGES = ['./index.html', './student.html']
const SHELL = [...PAGES, './manifest.webmanifest', './student.webmanifest', './favicon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png']

/** 화면 주소를 저장 이름으로: 학생 화면이면 student.html, 그 밖의 앱 주소는 담임 화면 index.html */
function pageKey(url) {
  return new URL(url).pathname.endsWith('/student.html') ? './student.html' : './index.html'
}

/** 저장해 둔다: 이미 있으면 그대로, 지난 버전 저장소에 같은 파일(이름이 같으면 내용도 같다)이 있으면 옮겨 오고, 없을 때만 받는다 */
async function keep(cache, url) {
  if (await cache.match(url, ANY)) return
  const old = await caches.match(url, ANY)
  if (old) return cache.put(url, old)
  return cache.add(url).catch(() => {})
}

/** 화면(HTML)이 쓰는 프로그램 파일을 찾아 함께 저장한다(오프라인에서 화면이 비지 않게) */
async function cacheAssetsOf(cache, pageUrl) {
  const res = await cache.match(pageUrl)
  if (!res) return
  const html = await res.text()
  const files = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href)
  await Promise.all(files.map((u) => keep(cache, u)))
}

/** 지난 버전에서 쓰던 글꼴 조각을 옮겨 온다. 글꼴은 쓰는 글자 조각만 받으므로(한글은 조각이 많다) 미리 모두 받지 않는다 */
async function carryFonts(cache) {
  for (const name of await caches.keys()) {
    if (name === CACHE || !name.startsWith('class-on-')) continue
    const old = await caches.open(name)
    for (const req of await old.keys()) {
      if (req.url.endsWith('.woff2') && !(await cache.match(req, ANY))) await cache.put(req, await old.match(req))
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(SHELL)
      // 두 화면이 쓰는 파일을 미리 받아 둔다. 그래서 새 버전으로 바뀐 뒤 한 번도 안 연 화면도 오프라인에서 열린다
      for (const p of PAGES) await cacheAssetsOf(c, new URL(p, self.registration.scope).href)
      await carryFonts(c)
    }),
  )
})

self.addEventListener('activate', (event) => {
  // 지난 버전의 '화면 파일'만 지운다. 학생 자료(IndexedDB)는 다른 곳이라 그대로다
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('class-on-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// 화면에서 '새로고침' 버튼을 누르면(학생 화면은 앱을 닫을 때) 새 버전으로 바꾼다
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
      caches.open(CACHE).then((c) => Promise.all(urls.map((u) => keep(c, u)))),
    )
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // 화면 열기: 인터넷이 되면 새 것을, 안 되면 저장해 둔 것을. 담임·학생 화면은 각자 이름으로 저장한다
  if (req.mode === 'navigate') {
    const key = pageKey(req.url)
    event.respondWith(
      fetch(req)
        .then((res) => {
          const html = (res.headers.get('content-type') || '').includes('text/html')
          if (res.ok && html && !res.redirected) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(key, copy))
          }
          return res
        })
        .catch(() => caches.match(key, ANY).then((r) => r || Response.error())),
    )
    return
  }

  // 나머지 파일(이름에 버전이 들어 있음): 저장해 둔 것을 먼저
  event.respondWith(
    caches.match(req, ANY).then(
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

// 휴대폰 알림: 알림에는 내용이 없다. 늘 같은 문장만 띄우고, 내용은 앱을 열어 잠긴 상자에서 읽는다
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Class On 학생', {
      body: '담임 선생님이 새 소식을 보냈어요. 눌러서 확인하세요.',
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: 'class-on-new',
      renotify: true,
    }),
  )
})

// 알림을 누르면 학생 화면을 연다(이미 열려 있으면 그 창으로)
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).pathname.endsWith('/student.html'))
      if (open) return open.focus()
      return self.clients.openWindow(new URL('./student.html', self.registration.scope).href)
    }),
  )
})
