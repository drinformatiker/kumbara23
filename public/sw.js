// Service Worker: App aufs Handy (PWA) und schnelleres Laden.
// - Bibliotheken, Schriften, Symbole: aus dem Speicher, im Hintergrund aktualisiert
// - Eigene Seiten, CSS, JS: immer zuerst frisch vom Server, ohne Netz aus dem Speicher
// - Daten (Supabase, /api) und Kartenkacheln werden NIE gespeichert
// Nach größeren Änderungen VERSION erhöhen, dann wird der alte Speicher gelöscht.

const VERSION = 'qx-v7';
const OFFLINE = '/offline';
const VORAB = [OFFLINE, '/css/style.css', '/icons/icon-192.png', '/js/i18n.js', '/js/i18n-tr.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(VORAB)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const NIE = ['/api/', '/config.js', '/sw.js'];
const LANGLEBIG = ['/vendor/', '/icons/'];

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, Kartenkacheln, Google: nicht anfassen
  if (NIE.some((p) => url.pathname.startsWith(p))) return;

  if (LANGLEBIG.some((p) => url.pathname.startsWith(p))) {
    e.respondWith(ausSpeicherMitAuffrischen(req));
    return;
  }
  e.respondWith(zuerstNetz(req));
});

async function ausSpeicherMitAuffrischen(req) {
  const speicher = await caches.open(VERSION);
  const alt = await speicher.match(req);
  const neu = fetch(req).then((antwort) => {
    if (antwort.ok) speicher.put(req, antwort.clone());
    return antwort;
  }).catch(() => alt);
  return alt || neu;
}

async function zuerstNetz(req) {
  const speicher = await caches.open(VERSION);
  try {
    const antwort = await fetch(req);
    if (antwort.ok) speicher.put(req, antwort.clone());
    return antwort;
  } catch {
    const alt = await speicher.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (alt) return alt;
    if (req.mode === 'navigate') return speicher.match(OFFLINE);
    return Response.error();
  }
}
