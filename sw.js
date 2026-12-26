// ツミキapp の Service Worker
// ･ページ(index.html)… ネットを先に見て、つながらないときだけ保存しておいたものを出す(更新はすぐ届く)
// ･画像･フォント･音 … 保存しておいたものをすぐ出し、裏で新しいものに入れ替える
// ･Google Fonts … 同じく保存して、ネットがなくても文字の形が変わらないようにする
// ･それ以外(アクセス解析･YouTube など)… 何もしない

const CACHE = 'tsumiki-v8';
const FONT_CACHE = 'tsumiki-fonts-v1';
const NETWORK_TIMEOUT_MS = 4000;

// 初めて開いたときに保存しておくもの(フォントは大きいので、使ったときに保存する)
const PRECACHE = [
    './',
    'manifest.webmanifest',
    'data-merge.js?v=1',
    'favicon-v2.ico?v=2',
    'favicon-v2.png',
    'favicon-v2-17x.png?v=2',
    'favicon-v2-32x.png?v=2',
    'favicon-v2-48x.png?v=2',
    'apple-touch-icon-v2.png?v=2',
    'app-icon-192.png',
    'app-icon-512.png',
    'tsumiki_logo.svg',
    'tsumiki_logo_akarui.svg',
    '1024,1024_icon.png',
    'guide.png',
    'arrow_down.webp',
    'delete.webp',
    'drag_handle.webp',
    'drag_handle_kuro.webp',
    'export.webp',
    'import.webp',
    'loop_off.webp',
    'loop_on.webp',
    'moon.webp',
    'sun.webp',
    'next.webp',
    'prev.webp',
    'play.webp',
    'pause.webp',
    'settings.webp',
    'no_settings.webp',
    'shuffle_off.webp',
    'shuffle_on.webp',
    'volume.webp',
    'volume_low.webp',
    'volume_mute.webp',
    'warning.webp',
    'del_icon.webp',
    'edit.webp',
    'fullscreen.webp',
    'jidouteisi_timer.webp',
    'music.webp',
    'reco.webp',
    'settigns_general.webp',
    'settigns_timer.webp',
    'settings_e.webp',
    'settings_other.webp',
    'settings_todo.webp',
    'timer.webp',
    'todo.webp',
    'toukei.webp',
    'tuuti.webp',
    'tuuti.wav',
    'Smartphone-UI_Sound02-08(Dry).mp3'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // 1つ失敗しても残りは保存する
        await Promise.all(PRECACHE.map(url =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => { })
        ));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keep = [CACHE, FONT_CACHE, 'tsumiki-push-log'];
        const keys = await caches.keys();
        await Promise.all(keys.filter(k => !keep.includes(k)).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    if (req.mode === 'navigate' && url.origin === location.origin) {
        // アプリのページ(/ と /index.html)だけ。404 のページや llms.txt などを開いたときに、
        // それをアプリとして保存し直してしまわないように、ほかのページには触らない
        if (isAppPage(url)) event.respondWith(networkFirst(req));
        return;
    }
    if (url.origin === location.origin) {
        // 音楽の Range リクエストなどは触らない
        if (req.headers.has('range')) return;
        event.respondWith(staleWhileRevalidate(req, CACHE));
        return;
    }
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        event.respondWith(staleWhileRevalidate(req, FONT_CACHE));
    }
});

function isAppPage(url) {
    const scope = new URL(self.registration.scope).pathname;
    return url.pathname === scope || url.pathname === scope + 'index.html';
}

async function networkFirst(req) {
    const cache = await caches.open(CACHE);
    // ブラウザの HTTP キャッシュ(GitHub Pages は10分)に止められず、いつも新しいページを確かめにいく
    const fresh = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
        if (res && res.ok) cache.put('./', res.clone());
        return res;
    });
    try {
        return await withTimeout(fresh, NETWORK_TIMEOUT_MS);
    } catch (e) {
        // つながらない/遅すぎるときは保存しておいたページ。それもなければネットを待つ
        const cached = await cache.match('./');
        if (cached) return cached;
        return fresh;
    }
}

async function staleWhileRevalidate(req, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(req);
    const update = fetch(req).then(res => {
        // opaque(Google Fonts の一部)も保存できるようにする
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
    }).catch(() => null);
    if (cached) return cached;
    const res = await update;
    return res || Response.error();
}

function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), ms);
        promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
    });
}

// 通知サーバー(tsumiki-push)からの通知。中身は { k: 'todo', l: 'ja'|'en', m: 何分前, h: '7:30', n: 件数 } だけ
// (ToDo の文字は預けていないので、時刻だけの文にする)。届いたら必ず通知を出す決まり
// 受け取った記録(いつ届いたか･表示できたか)を残す。アプリの「テスト通知を送る」で、届いたかどうかを確かめるのに使う
const PUSH_LOG_CACHE = 'tsumiki-push-log';
async function writePushLog(entry) {
    try {
        const cache = await caches.open(PUSH_LOG_CACHE);
        await cache.put('push-log', new Response(JSON.stringify({ ...entry, at: Date.now() })));
    } catch (e) { }
}

self.addEventListener('push', (event) => {
    let d = {};
    let parseError = '';
    try { d = event.data ? event.data.json() : {}; } catch (e) { d = {}; parseError = String(e); }
    const en = d.l === 'en';
    const h = typeof d.h === 'string' ? d.h : '';
    const m = Number(d.m) || 0;
    const n = Number(d.n) || 1;
    let body, tag;
    if (d.k === 'test') {
        body = en ? 'Test from the notification server' : '通知サーバーからのテスト通知です';
        tag = 'tsumiki-test';
    } else {
        if (en) {
            body = m > 0 ? `Your ${h} ToDo starts in ${m} min` : `It's time for your ${h} ToDo`;
            if (n > 1) body += ` (${n})`;
        } else {
            body = m > 0 ? `${h}のToDoまで、あと${m}分です` : `${h}のToDoの時間です`;
            if (n > 1) body += `(${n}件)`;
        }
        tag = 'tsumiki-todo-' + h;
    }
    event.waitUntil((async () => {
        try {
            await self.registration.showNotification(en ? 'Tsumiki' : 'ツミキapp', {
                body,
                icon: 'app-icon-192.png',
                tag
            });
            await writePushLog({ kind: d.k || '', shown: true, hasData: !!event.data, parseError });
        } catch (e) {
            await writePushLog({ kind: d.k || '', shown: false, error: String(e), hasData: !!event.data, parseError });
        }
    })());
});

// 通知を押したらアプリを前に出す
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil((async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of list) {
            if ('focus' in c) return c.focus();
        }
        if (self.clients.openWindow) return self.clients.openWindow('./');
    })());
});
