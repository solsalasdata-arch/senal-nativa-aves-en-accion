importScripts('/pwa-shell.js');
const CACHE_PREFIX = 'senal-nativa-pwa-';
const CACHE_NAME = `${CACHE_PREFIX}v11-${self.PWA_SHELL.revision}`;
const AR_VIEWER = '/ar/viewer.html';
const AR_SCRIPTS = new Set([
  'https://aframe.io/releases/1.4.2/aframe.min.js',
  'https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image-aframe.prod.js'
]);
const SHELL = ['/index.html', '/manifest.json', AR_VIEWER, ...self.PWA_SHELL.assets];

// Core static assets and 21 species photos + 21 real .mp3 calls to pre-cache for offline trail usage
const PRECACHE_ASSETS = [
  '/ar/targets.mind',
  '/favicon-64.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/assets/aistudio/Aves_en_Acci_n_5f43966c.jpg',
  '/assets/aistudio/Botanical_park_start_screen_logo_11198c3d_2d966cdf.jpg',
  '/assets/aistudio/Botanical_park_start_screen_logo_546dfb3b_47fb3d00.jpg',
  '/assets/aistudio/Remove_text_from_screen_248c7528_824b6a34.jpg',
  '/assets/aistudio/Toucan_perched_on_branch_8ab41bfc_230157f9.jpg',
  '/assets/aistudio/c3da3f37-f246-40f4-8d25-1958fb93d2f1_0d2a7f41.jpeg',
  '/assets/aistudio/chinchero_chico_portrait.jpg',
  '/assets/aistudio/picaflor_comun.jpg',
  '/assets/aistudio/picaflor_cometa.jpg',
  '/assets/aistudio/urutau.jpg',
  '/assets/aistudio/jote_real.jpg',
  // Toucan guide voice lines (/assets/voz/)
  '/assets/voz/tucan-saludo-menu-es.mp3',
  '/assets/voz/tucan-saludo-menu-en.mp3',
  '/assets/voz/tucan-bienvenida-es.mp3',
  '/assets/voz/tucan-bienvenida-en.mp3',
  // 21 Bird Images (/assets/aves/)
  encodeURI('/assets/aves/1-Chingolo.jpg'),
  encodeURI('/assets/aves/2-Tangara sacaya.jpg'),
  encodeURI('/assets/aves/3-Chercán.jpg'),
  encodeURI('/assets/aves/4-Zorzal colorado.jpg'),
  encodeURI('/assets/aves/5-Paloma picazuro.jpg'),
  encodeURI('/assets/aves/6-Saltator de pico dorado.jpg'),
  encodeURI('/assets/aves/7-Benteveo.jpg'),
  encodeURI('/assets/aves/8-Tero.jpg'),
  encodeURI('/assets/aves/9-Jilguero azafranado.jpg'),
  encodeURI('/assets/aves/10-Tordo renegrido.jpg'),
  encodeURI('/assets/aves/11-Urraca morada.JPG'),
  encodeURI('/assets/aves/12-Suirirí real.jpg'),
  encodeURI('/assets/aves/13-Carancho.jpg'),
  encodeURI('/assets/aves/14-Hornero.jpg'),
  encodeURI('/assets/aves/15-Candelita de gorro pardo.jpg'),
  encodeURI('/assets/aves/16-Parula tropical.jpg'),
  encodeURI('/assets/aves/17-Pava de los yungas.png'),
  encodeURI('/assets/aves/18-Aratinga mitrada.jpg'),
  encodeURI('/assets/aves/19-Tangara azul y amarilla.png'),
  encodeURI('/assets/aves/20-Ticotico cejicanelo.jpg'),
  encodeURI('/assets/aves/21-Tordo bayo.jpg'),
  // 8 Character Avatar portraits (/assets/characters/)
  '/assets/characters/yunga-nino.jpg',
  '/assets/characters/yunga-nina.jpg',
  '/assets/characters/quebrada-nino.jpg',
  '/assets/characters/quebrada-nina.jpg',
  '/assets/characters/puna-nino.jpg',
  '/assets/characters/puna-nina.jpg',
  '/assets/characters/cientifico.jpg',
  '/assets/characters/exploradora.jpg',
  // 22 Bird Songs (.mp3 in /assets/aves/)
  encodeURI('/assets/aves/1-Chingolo.mp3'),
  encodeURI('/assets/aves/2-Tangara sacaya.mp3'),
  encodeURI('/assets/aves/3-Chercán.mp3'),
  encodeURI('/assets/aves/4-Zorzal colorado.mp3'),
  encodeURI('/assets/aves/5-Paloma picazuro.mp3'),
  encodeURI('/assets/aves/6-Saltator de pico dorado.mp3'),
  encodeURI('/assets/aves/7-Benteveo.mp3'),
  '/assets/aves/tucan-grande.mp3',
  encodeURI('/assets/aves/8-Tero.mp3'),
  encodeURI('/assets/aves/9-Jilguero azafranado.mp3'),
  encodeURI('/assets/aves/10-Tordo renegrido.mp3'),
  encodeURI('/assets/aves/11-Urraca morada.mp3'),
  encodeURI('/assets/aves/12-Suirirí real.mp3'),
  encodeURI('/assets/aves/13-Carancho.mp3'),
  encodeURI('/assets/aves/14-Hornero.mp3'),
  encodeURI('/assets/aves/15-Candelita de gorro pardo.mp3'),
  encodeURI('/assets/aves/16-Parula tropical.mp3'),
  encodeURI('/assets/aves/17-Pava de los yungas.mp3'),
  encodeURI('/assets/aves/18-Aratinga mitrada.mp3'),
  encodeURI('/assets/aves/19-Tangara azul y amarilla.mp3'),
  encodeURI('/assets/aves/20-Ticotico cejicanelo.mp3'),
  encodeURI('/assets/aves/21-Tordo bayo.mp3')
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL);
    await Promise.allSettled(
      [...PRECACHE_ASSETS, ...AR_SCRIPTS].map(url => cache.add(url))
    );
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isARScript = AR_SCRIPTS.has(url.href);
  if (!isARScript && url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (url.pathname === AR_VIEWER) {
      event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        return await cache.match(AR_VIEWER) || fetch(request);
      })());
      return;
    }
    if (!['/', '/app', '/index.html'].includes(url.pathname)) return;
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) return response;
      } catch {}
      const cache = await caches.open(CACHE_NAME);
      return await cache.match('/index.html') || Response.error();
    })());
    return;
  }

  if (!isARScript && !('/ar/targets.mind' === url.pathname || SHELL.includes(url.pathname) ||
    url.pathname.startsWith('/assets/') || PRECACHE_ASSETS.includes(url.pathname))) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const range = request.headers.get('Range');
    if (cached) {
      if (!range) return cached;
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) return fetch(request);
      const bytes = await cached.blob();
      const start = match[1] ? Number(match[1]) : Math.max(0, bytes.size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), bytes.size - 1) : bytes.size - 1;
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.size}` } });
      const body = bytes.slice(start, end + 1);
      return new Response(body, {
        status: 206,
        headers: {
          'Content-Type': bytes.type,
          'Content-Range': `bytes ${start}-${end}/${bytes.size}`,
          'Content-Length': String(body.size)
        }
      });
    }
    const response = await fetch(request);
    if (response.status === 200 && !response.headers.get('Content-Type')?.includes('text/html')) {
      const copy = response.clone();
      await cache.put(request, copy).catch(() => {});
    }
    return response;
  })());
});
