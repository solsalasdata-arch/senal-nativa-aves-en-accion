import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import handler, { identifyWithFallback, normalizeModelAnswer, parseImage } from '../api/identify-bird.ts';
import { findCatalogBird } from '../src/data/birdsData';

async function post(input: { body: unknown } | { chunks: Buffer[] }, request = {
  method: 'POST', origin: 'https://app.example'
}) {
  const req = Object.assign(Readable.from('chunks' in input ? input.chunks : []), {
    method: request.method,
    headers: { origin: request.origin, host: 'app.example' },
    ...('body' in input ? { body: input.body } : {})
  });
  let body: unknown;
  const res = {
    statusCode: 0,
    setHeader() {},
    end(text: string) { body = JSON.parse(text); }
  };
  await handler(req as unknown as IncomingMessage, res as unknown as ServerResponse);
  return { status: res.statusCode, body };
}

test('rejects oversized bodies whether pre-parsed or streamed', async () => {
  const body = { image: '', extra: 'a'.repeat(1_503_000) };
  const raw = JSON.stringify(body);
  for (const input of [{ body }, { body: raw }, { chunks: [Buffer.from(raw)] }]) {
    assert.deepEqual(await post(input), { status: 413, body: { error: 'payload_too_large' } });
  }
});

test('accepts JPEG, PNG and WebP signatures and rejects missing or mismatched images', async () => {
  const headers = {
    jpeg: Buffer.from([0xff, 0xd8, 0xff]),
    png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    webp: Buffer.from('RIFFxxxxWEBP')
  };
  for (const [format, bytes] of Object.entries(headers)) {
    const data = bytes.toString('base64');
    const mimeType = `image/${format}`;
    assert.deepEqual(parseImage(`data:${mimeType};base64,${data}`), { mimeType, data });
  }
  for (const input of [{}, { image: `data:image/png;base64,${headers.jpeg.toString('base64')}` }]) {
    assert.deepEqual(await post({ body: input }), { status: 415, body: { error: 'invalid_image' } });
  }
  assert.deepEqual(await post({ body: '{' }), { status: 400, body: { error: 'invalid_body' } });
});

test('accepts only an exact catalog number for catalog classifications', () => {
  assert.deepEqual(normalizeModelAnswer({ kind: 'catalog', catalogNumber: '001' }), {
    kind: 'catalog', catalogNumber: '001'
  });
  assert.throws(() => normalizeModelAnswer({ kind: 'catalog', catalogNumber: 'bird 001' }));
  assert.throws(() => normalizeModelAnswer({ kind: 'catalog', catalogNumber: '1' }));
});

test('Ticotico and Chinchero have distinct codes, journal IDs and scientific names', () => {
  const pairs = [
    ['020', '020-ticotico-cejicanelo', 'Syndactyla rufosuperciliata'],
    ['022', '022-chinchero-chico', 'Lepidocolaptes angustirostris']
  ];
  for (const [number, id, scientificName] of pairs) {
    assert.deepEqual(normalizeModelAnswer({ kind: 'catalog', catalogNumber: number }), { kind: 'catalog', catalogNumber: number });
    const bird = findCatalogBird(number);
    assert.equal(bird?.id, id);
    assert.equal(bird?.scientificName, scientificName);
  }
  assert.equal(findCatalogBird('000'), undefined);
});

test('handler rejects disallowed methods and origins before provider calls', async () => {
  assert.deepEqual(await post({ body: {} }, { method: 'GET', origin: '' }), {
    status: 405, body: { error: 'method_not_allowed' }
  });
  assert.deepEqual(await post({ body: {} }, { method: 'POST', origin: 'https://other.example' }), {
    status: 403, body: { error: 'forbidden' }
  });
});

test('handler returns normalized provider output and fails cleanly on unavailable or invalid output', async t => {
  const env = ['GEMINI_API_KEY', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'] as const;
  const previous = env.map(key => process.env[key]);
  t.after(() => env.forEach((key, index) => {
    const value = previous[index];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }));
  env.forEach(key => delete process.env[key]);
  const image = 'data:image/jpeg;base64,/9j/';
  assert.deepEqual(await post({ body: { image } }), { status: 503, body: { error: 'not_configured' } });
  process.env.GEMINI_API_KEY = 'test-only';
  let text = '{"kind":"catalog","catalogNumber":"022"}';
  const provider = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] })
  );
  const chunks = [Buffer.from(JSON.stringify({ image }))];
  assert.deepEqual(await post({ chunks }), { status: 200, body: { kind: 'catalog', catalogNumber: '022' } });
  text = 'not JSON';
  assert.deepEqual(await post({ body: { image } }), { status: 502, body: { error: 'identification_failed' } });
  assert.equal(provider.mock.callCount(), 2);
});

test('rejects malformed or incomplete model answers instead of inventing no_bird', () => {
  assert.throws(() => normalizeModelAnswer({ kind: 'unknown' }));
  assert.throws(() => normalizeModelAnswer({ kind: 'catalog' }));
  assert.throws(() => normalizeModelAnswer(null));
});

test('tries fallback after transient model failure and returns its answer', async () => {
  const calls: string[] = [];
  const answer = await identifyWithFallback(['primary', 'fallback'], async (model) => {
    calls.push(model);
    if (model === 'primary') throw Object.assign(new Error('unavailable'), { status: 503 });
    return { text: '{"kind":"no_bird"}' };
  });
  assert.deepEqual(calls, ['primary', 'fallback']);
  assert.deepEqual(answer, { text: '{"kind":"no_bird"}' });
});

test('tries fallback when the configured model is unavailable', async () => {
  const calls: string[] = [];
  const answer = await identifyWithFallback(['missing-model', 'fallback'], async (model) => {
    calls.push(model);
    if (model === 'missing-model') throw Object.assign(new Error('model not found'), { status: 404 });
    return { text: '{"kind":"no_bird"}' };
  });
  assert.deepEqual(calls, ['missing-model', 'fallback']);
  assert.deepEqual(answer, { text: '{"kind":"no_bird"}' });
});

test('does not retry permanent model errors', async () => {
  const calls: string[] = [];
  await assert.rejects(() => identifyWithFallback(['primary', 'fallback'], async (model) => {
    calls.push(model);
    throw Object.assign(new Error('bad request'), { status: 400 });
  }));
  assert.deepEqual(calls, ['primary']);
});

test('does not make another provider call when the quota is exhausted', async () => {
  const calls: string[] = [];
  const error = Object.assign(new Error('quota exhausted'), { status: 429 });
  await assert.rejects(identifyWithFallback(['primary', 'fallback'], async model => {
    calls.push(model);
    throw error;
  }), error);
  assert.deepEqual(calls, ['primary']);
});

test('shared quota denies identification or fails closed before contacting Gemini', async t => {
  const env = {
    GEMINI_API_KEY: 'test-only',
    UPSTASH_REDIS_REST_URL: 'https://quota.example',
    UPSTASH_REDIS_REST_TOKEN: 'test-only'
  };
  const saved = Object.entries(env).map(([key]) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  let reply = Response.json({ result: 0 });
  const fetch = t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(input, env.UPSTASH_REDIS_REST_URL);
    const command = JSON.parse(String(init.body));
    assert.equal(command[0], 'EVAL');
    assert.deepEqual(command.slice(-3), ['60', '240', '60000']);
    return reply;
  });
  const body = { image: 'data:image/jpeg;base64,/9j/' };
  assert.deepEqual(await post({ body }), { status: 429, body: { error: 'rate_limited' } });
  assert.equal(fetch.mock.callCount(), 1);
  reply = new Response(null, { status: 503 });
  assert.deepEqual(await post({ body }), { status: 503, body: { error: 'quota_unavailable' } });
  assert.equal(fetch.mock.callCount(), 2);
});
