const CACHE_NAME = 'ccr-ppo2-v0.9b-2';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './icon.webp',
    './icon_512.png',
    './powergxicon.png',
    './triggerfish.webp'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            // 分开缓存，避免单个资源失败导致整个预缓存原子性挂掉
            await Promise.allSettled(
                ASSETS_TO_CACHE.map(url => cache.add(url).catch(err => {
                    console.warn(`[SW] Pre-cache skipped for ${url}:`, err);
                }))
            );
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        Promise.all([
            self.clients.claim(),
            caches.keys().then((keyList) => {
                return Promise.all(
                    keyList.map((key) => {
                        if (key !== CACHE_NAME) {
                            return caches.delete(key);
                        }
                    })
                );
            })
        ])
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    // 仅拦截本源 GET 请求
    if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) {
        return;
    }

    event.respondWith((async () => {
        try {
            // 3秒网络超时控制：在弱网或偏远潜点网络挂起时快速回退到本地离线缓存
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 3000);

            // cache: 'no-cache' 绕过浏览器 HTTP 强缓存，保证获取最新版本
            const networkResponse = await fetch(req, {
                cache: 'no-cache',
                signal: ctl.signal
            });
            clearTimeout(timer);

            if (networkResponse && networkResponse.ok) {
                const responseToCache = networkResponse.clone();
                event.waitUntil(
                    caches.open(CACHE_NAME).then((cache) => {
                        return cache.put(req, responseToCache);
                    })
                );
            }
            return networkResponse;
        } catch (_) {
            // 离线或网络超时：匹配本地缓存（ignoreSearch 支持带 query 参数如 ?v=2）
            const cachedResponse = await caches.match(req, { ignoreSearch: true });
            if (cachedResponse) {
                return cachedResponse;
            }

            // 导航请求（如离线访问根路径）回退至 index.html
            if (req.mode === 'navigate') {
                const fallback = await caches.match('./index.html');
                if (fallback) return fallback;
            }

            return Response.error();
        }
    })());
});
