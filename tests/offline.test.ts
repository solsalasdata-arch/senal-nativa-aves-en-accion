import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { isMindARTargetAvailable } from '../src/utils/camera';

const origin = 'https://senal.test';
const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const activeCache = 'senal-nativa-pwa-v11-release';
const target = '/ar/targets.mind';

function offlineWorker() {
  const installed = new Map<string, Response>();
  const deleted: string[] = [];
  const listeners: Record<string, (event: any) => void> = {};
  const absolute = (url: string | Request) => new URL(typeof url === 'string' ? url : url.url, origin).href;
  const cache = {
    async add(url: string) {
      if (url.endsWith('apple-touch-icon.png')) throw new Error('optional resource failed');
      installed.set(absolute(url), new Response(url));
    },
    async addAll(urls: string[]) {
      for (const url of urls) await cache.add(url);
    },
    async match(url: string | Request) { return installed.get(absolute(url))?.clone(); }
  };
  const self = {
    location: { origin },
    clients: { async claim() {} },
    addEventListener(name: string, listener: (event: any) => void) { listeners[name] = listener; }
  };
  runInNewContext(worker, {
    Response, URL, encodeURI, self,
    importScripts(url: string) {
      assert.equal(url, '/pwa-shell.js');
      Object.assign(self, { PWA_SHELL: { revision: 'release', assets: ['/assets/index-sample.js', '/assets/index-sample.css'] } });
    },
    caches: {
      async open(name: string) { assert.equal(name, activeCache); return cache; },
      async keys() { return [activeCache, 'senal-nativa-pwa-v9', 'another-app-cache']; },
      async delete(key: string) { deleted.push(key); }
    },
    async fetch() { throw new TypeError('offline'); }
  });
  async function lifetime(name: string) {
    let done: Promise<void> | undefined;
    listeners[name]({ waitUntil(value: Promise<void>) { done = value; } });
    await done;
  }
  function fetch(request: { url: string; method: string; headers: Headers; mode?: string }) {
    let response: Promise<Response> | undefined;
    listeners.fetch({ request, respondWith(value: Promise<Response>) { response = value; } });
    return response;
  }
  return { installed, deleted, lifetime, fetch };
}

test('worker caches a complete shell, the AR assets and only deletes old app caches', async () => {
  const sw = offlineWorker();
  await sw.lifetime('install');
  await sw.lifetime('activate');
  assert.deepEqual(sw.deleted, ['senal-nativa-pwa-v9']);
  for (const url of ['/index.html', '/assets/index-sample.js', '/assets/index-sample.css', target,
    'https://aframe.io/releases/1.4.2/aframe.min.js',
    'https://cdn.jsdelivr.net/npm/mind-ar@1.2.5/dist/mindar-image-aframe.prod.js']) {
    assert.ok(sw.installed.has(new URL(url, origin).href), url);
  }
  const result = await sw.fetch({ url: origin + '/app?sn=station', method: 'GET', mode: 'navigate', headers: new Headers() });
  assert.equal(await result?.text(), '/index.html');
  const viewer = await sw.fetch({ url: origin + '/ar/viewer.html', method: 'GET', mode: 'navigate', headers: new Headers() });
  assert.equal(await viewer?.text(), '/ar/viewer.html');
  assert.equal(sw.fetch({ url: 'https://www.googleapis.com/drive/v3/files', method: 'GET', headers: new Headers() }), undefined);
  assert.equal(sw.fetch({ url: origin + '/api/identify-bird', method: 'POST', headers: new Headers() }), undefined);
  const range = await sw.fetch({ url: origin + target, method: 'GET', headers: new Headers({ Range: 'bytes=0-2' }) });
  assert.equal(range?.status, 206);
  assert.equal(await range?.text(), '/ar');
});

test('crawler files bypass the app navigation fallback', () => {
  const sw = offlineWorker();
  for (const pathname of ['/robots.txt', '/sitemap.xml']) {
    for (const mode of ['navigate', 'cors']) {
      assert.equal(sw.fetch({ url: origin + pathname, method: 'GET', headers: new Headers(), mode }), undefined);
    }
  }
});

test('MindAR availability uses a cached GET and rejects HTML and unavailable targets', async t => {
  const sw = offlineWorker();
  await sw.lifetime('install');
  const { signal } = new AbortController();
  const mock = t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(input, target);
    assert.equal(init.signal, signal);
    assert.notEqual(init.cache, 'no-store');
    assert.equal(init.method ?? 'GET', 'GET');
    const response = sw.fetch(new Request(origin + input, init));
    assert.ok(response);
    return response;
  });
  assert.equal(await isMindARTargetAvailable(signal), true);
  assert.equal(mock.mock.callCount(), 1);
  sw.installed.set(origin + target, new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  assert.equal(await isMindARTargetAvailable(signal), false);
  sw.installed.delete(origin + target);
  assert.equal(await isMindARTargetAvailable(signal), false);
});
