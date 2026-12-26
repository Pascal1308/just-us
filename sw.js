const CACHE = "unsere-liebe-v8";
const RUNTIME = "unsere-liebe-runtime";
const FILES = ["./", "index.html", "style.css", "config.js", "exif.js", "zip.js", "app.js", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-512.png",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css"];
const KEEP_REMOTE = ["cdn.jsdelivr.net"]; // Länderumrisse einmal laden, danach offline

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE && x !== RUNTIME).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (KEEP_REMOTE.includes(u.host)) {
    e.respondWith(caches.open(RUNTIME).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (u.origin !== location.origin) return; // Karte & Ortssuche live
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
