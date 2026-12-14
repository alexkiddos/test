/* Service worker de LaWatture : installation (PWA), démarrage rapide et usage hors ligne.
 *
 * Stratégies, par type de ressource :
 *  - appli (index.html, js/, styles/, manifeste, icônes) : réseau d'abord avec délai court (2,5 s),
 *    repli sur le cache : une mise à jour poussée sur GitHub Pages est prise au prochain chargement,
 *    sans numéro de version à incrémenter ici ;
 *  - bibliothèques versionnées (MapLibre @x.y.z sur jsDelivr) : cache d'abord ; police Inter : avec l'appli ;
 *  - fond de carte OpenFreeMap : tuiles, glyphes et sprites (URL versionnées) en cache d'abord,
 *    plafonné ; TileJSON et style Liberty (non versionnés) en « périmé puis rafraîchi » ;
 *  - bornes (branche data) : stations.json / details.json servis tout de suite depuis le cache et
 *    rafraîchis en arrière-plan (de même pour les tuiles details/X_Y.json) ; status.json (dispo en direct) réseau d'abord. `fresh=1` dans l'URL
 *    force le réseau (l'appli s'en sert quand la version des stations a changé) ;
 *  - recherche d'adresses, calcul d'itinéraire (API) : réseau seulement (jamais mis en cache).
 * Les paramètres de requête des données (?t=…) sont ignorés pour la clé de cache.
 */
const V = 'v1';
// lib-v2 : MapLibre est maintenant chargé en CORS (vérification d'intégrité SRI) ; les copies opaques de lib-v1
// feraient échouer cette vérification.
const C = { app: `app-${V}`, lib: 'lib-v2', tiles: `tiles-${V}`, data: `data-${V}` };
const TILE_MAX = 2500;           // ≈ 60–100 Mo de tuiles vectorielles au plus
const APP_TIMEOUT = 2500, DATA_TIMEOUT = 4000;

const SHELL = ['./', 'index.html', 'styles/app.css', 'js/app.js', 'js/routage.js', 'js/guidage.js', 'js/transfert.js', 'manifest.webmanifest', 'synthese_par_route.csv',
  'styles/day.json', 'styles/night.json', 'styles/shields.json', 'styles/shields.png', 'styles/shields@2x.json', 'styles/shields@2x.png',
  'assets/icon-192.png', 'assets/fonts/inter-latin-wght-normal.woff2', 'assets/fonts/inter-latin-ext-wght-normal.woff2', 'assets/splash-logo.png', 'assets/search-logo.png', 'assets/logo-compact-32.png', 'assets/logo-compact-64.png', 'assets/logo-compact-192.png'];
const LIBS = ['https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/dist/maplibre-gl.js',
  'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/dist/maplibre-gl.css'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const app = await caches.open(C.app);
    // un fichier manquant ne doit pas bloquer l'installation
    await Promise.all(SHELL.map(u => app.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    const lib = await caches.open(C.lib);
    await Promise.all(LIBS.map(u => lib.add(new Request(u, { mode: 'cors' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keep = new Set(Object.values(C));
    for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('délai')), ms))]);
const okToCache = r => r && (r.ok || r.type === 'opaque');

// réseau d'abord (avec délai), repli sur le cache ; la réponse réseau met le cache à jour
async function networkFirst(req, cacheName, ms, key = req, preload) {
  const cache = await caches.open(cacheName);
  const net = (async () => {
    const r = (preload && await preload) || await fetch(req);
    if (okToCache(r)) cache.put(key, r.clone()).catch(() => {});
    return r;
  })();
  try { return await timeout(net, ms); }
  catch (err) {
    const hit = await cache.match(key, { ignoreSearch: key === req ? false : true });
    if (hit) { net.catch(() => {}); return hit; }
    return net;      // rien en cache : on attend le réseau jusqu'au bout
  }
}
// cache d'abord, réseau sinon
async function cacheFirst(req, cacheName, { max } = {}) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (okToCache(r)) {
    await cache.put(req, r.clone()).catch(() => {});
    if (max && Math.random() < 0.05) trim(cache, max);   // ménage de temps en temps
  }
  return r;
}
// réponse du cache tout de suite, rafraîchie en arrière-plan
async function staleWhileRevalidate(e, req, cacheName, key = req) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(key);
  const net = fetch(req).then(r => { if (okToCache(r)) cache.put(key, r.clone()).catch(() => {}); return r; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}
// les plus anciennes entrées partent d'abord (cache.keys() suit l'ordre d'insertion)
async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                      // itinéraires (POST) : réseau seulement
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;

  // pages de l'appli
  if (req.mode === 'navigate') {
    e.respondWith(networkFirst(req, C.app, APP_TIMEOUT, new Request('index.html'), e.preloadResponse)
      .catch(async () => (await caches.match('index.html')) || Response.error()));
    return;
  }
  if (same) {
    // jeu de données local (?data=…) ou autre JSON de données : traité comme les données distantes
    if (isData(url)) return e.respondWith(data(e, url));
    e.respondWith(networkFirst(req, C.app, APP_TIMEOUT));
    return;
  }
  switch (url.hostname) {
    case 'cdn.jsdelivr.net':
      return e.respondWith(cacheFirst(req, C.lib));
    case 'tiles.openfreemap.org':
      // /planet (TileJSON) et /styles/… : non versionnés ; tuiles, glyphes et sprites : versionnés
      if (url.pathname === '/planet' || url.pathname.startsWith('/styles/')) return e.respondWith(staleWhileRevalidate(e, req, C.tiles));
      return e.respondWith(cacheFirst(req, C.tiles, { max: TILE_MAX }));
    case 'raw.githubusercontent.com':
      if (isData(url)) return e.respondWith(data(e, url));
      return e.respondWith(staleWhileRevalidate(e, req, C.app));   // sprite des cartouches de routes
    default:
      return;                                            // recherche d'adresses, autres : réseau normal
  }
});

// fichiers de bornes : stations, statut, détails entiers ou par tuile (details/X_Y.json)
const isData = url => /\/(stations|details|status|meta)\.json$|\/details\/-?\d+_-?\d+\.json$/.test(url.pathname);
// bornes : clé sans paramètres (le ?t=… change toutes les 2 min)
function data(e, url) {
  const key = new Request(url.origin + url.pathname);
  const fresh = url.searchParams.has('fresh');
  if (/\/(status|meta)\.json$/.test(url.pathname) || fresh) return networkFirst(e.request, C.data, fresh ? 15000 : DATA_TIMEOUT, key);
  return staleWhileRevalidate(e, e.request, C.data, key);
}
