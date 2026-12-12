import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_PUBLIC_APP_URL } from '../src/utils/stationQr';

const canonical = new URL('/', DEFAULT_PUBLIC_APP_URL).href;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Vercel declares safe security headers for the app and static assets', () => {
  const { headers } = JSON.parse(read('vercel.json'));
  const global = headers.find((rule: { source: string }) => rule.source === '/(.*)');
  assert.ok(global);
  assert.deepEqual(Object.fromEntries(global.headers.map(({ key, value }: {key: string; value: string}) => [key, value])), {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  });
});

test('Spanish SEO metadata and WebApplication data share the public URL and an existing image', () => {
  const html = read('index.html');
  const meta = (attribute: 'name' | 'property', name: string) =>
    [...html.matchAll(/<meta (name|property)="([^"]+)" content="([^"]+)"/g)]
      .find(([, key, value]) => key === attribute && value === name)?.[3];
  assert.match(html, /<html lang="es-AR">/);
  assert.equal(html.match(/<link rel="canonical" href="([^"]+)"/)?.[1], canonical);
  const description = meta('name', 'description');
  assert.ok(description && /Jujuy/.test(description));
  assert.equal(meta('property', 'og:locale'), 'es_AR');
  assert.equal(meta('property', 'og:url'), canonical);
  assert.equal(meta('property', 'og:type'), 'website');
  assert.equal(meta('property', 'og:description'), description);
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  assert.equal(meta('name', 'twitter:description'), description);
  assert.equal(meta('name', 'twitter:title'), meta('property', 'og:title'));
  const image = new URL(meta('property', 'og:image')!);
  assert.equal(image.origin, new URL(canonical).origin);
  assert.ok(existsSync(new URL(`../public${image.pathname}`, import.meta.url)));
  assert.equal(meta('name', 'twitter:image'), image.href);
  assert.ok(meta('property', 'og:image:alt'));
  assert.equal(meta('name', 'twitter:image:alt'), meta('property', 'og:image:alt'));
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
  assert.equal(schema['@context'], 'https://schema.org');
  assert.equal(schema['@type'], 'WebApplication');
  assert.equal(schema.url, canonical);
  assert.equal(schema.inLanguage, 'es-AR');
  assert.match(schema.about.name, /Parque Botánico Municipal.*Barón Carlos María Schuel/);
});

test('robots discover the sitemap and only the canonical landing page is indexed in it', () => {
  assert.match(read('public/robots.txt'), /^User-agent: \*$/m);
  assert.match(read('public/robots.txt'), /^Allow: \/$/m);
  assert.ok(read('public/robots.txt').includes(`Sitemap: ${canonical}sitemap.xml`));
  const sitemap = read('public/sitemap.xml');
  assert.match(sitemap, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]), [canonical]);
});
