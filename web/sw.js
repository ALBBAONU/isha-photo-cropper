// Service Worker for 電腦測驗 大頭照自動擷取系統 (PWA + Android LINE Share Target)
const CACHE_NAME = 'isha-photo-cropper-v1';
const APP_SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

const SHARE_DB_NAME = 'isha-share-target-db';
const SHARE_STORE_NAME = 'pending_files';

function openShareDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSharedFiles(files) {
  const db = await openShareDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(SHARE_STORE_NAME);
    // 先清空舊的暫存檔，避免大 PDF 累積佔用手機空間
    store.clear();
    store.put({ files, ts: Date.now() }, 'latest');
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1. 攔截 Android 系統分享（LINE -> 分享 PDF/圖片到此 App）
  if (req.method === 'POST' && url.searchParams.get('share-target') === '1') {
    event.respondWith((async () => {
      try {
        const formData = await req.formData();
        const rawList = formData.getAll('shared_files');
        const validFiles = rawList.filter((f) => f && typeof f === 'object' && typeof f.size === 'number' && f.size > 0);
        if (validFiles.length > 0) {
          await saveSharedFiles(validFiles);
          return Response.redirect('./?shared=1', 303);
        }
        return Response.redirect('./?shared=empty', 303);
      } catch (err) {
        return Response.redirect('./?shared=err', 303);
      }
    })());
    return;
  }

  // 2. 一般 GET 請求：同網域採用「網路優先、離線快取備援」，確保上傳新版 GitHub Pages 立刻生效
  if (req.method === 'GET' && url.origin === self.location.origin) {
    event.respondWith((async () => {
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, netRes.clone()).catch(() => {});
        }
        return netRes;
      } catch (_) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('./index.html') || await caches.match('./');
          if (fallback) return fallback;
        }
        throw new Error('offline');
      }
    })());
  }
});
