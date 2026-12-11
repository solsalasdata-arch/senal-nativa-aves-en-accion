import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { createElement, Fragment, type ReactElement } from 'react';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/components/lazyViews.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  supported: { 'dynamic-import': false },
  plugins: [{
    name: 'lazy-modal-harness',
    setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react-harness', external: true }));
      builder.onResolve({ filter: /^react\/|Modal$|useModalEscape$/ }, args => ({ path: args.path, external: true }));
    }
  }]
});

function harness(resolveModal: (path: string) => unknown = require) {
  const slots: unknown[] = [];
  let cursor = 0;
  const react = require('react');
  const reactHarness = { ...react, useState(initial: unknown) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], (next: unknown) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
  } };
  const module = { exports: {} as Record<string, (props: { isOpen: boolean; onClose: () => void }) => any> };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)((path: string) => {
    if (path === 'react-harness') return reactHarness;
    if (path.endsWith('useModalEscape')) return { useModalEscape: () => undefined };
    if (path.endsWith('Modal')) return resolveModal(path);
    return require(path);
  }, module, module.exports);
  return (name: string, isOpen: boolean, onClose = () => {}) => {
    cursor = 0;
    return module.exports[name]({ isOpen, onClose });
  };
}

test('trivia keeps the same mounted view across close and reopen, but not before first open', () => {
  const render = harness();
  const name = 'TriviaAndBirdGuideModal';
  const view = (element: any) => element.props.children.props.children;
  assert.equal(render(name, false), null);
  const open = render(name, true);
  const closed = render(name, false);
  assert.equal(view(closed).props.viewProps.isOpen, false);
  assert.equal(view(closed).type, view(open).type);
  assert.equal(view(render(name, true)).type, view(open).type);
});

test('a modal load error has a local Spanish fallback, close and fresh lazy retry', () => {
  const render = harness();
  const name = 'GoogleDriveModal';
  let closed = false;
  const original = render(name, true, () => { closed = true; });
  const boundary = new original.type(original.props);
  boundary.state = original.type.getDerivedStateFromError();
  const error = boundary.render();
  assert.match(renderToStaticMarkup(error), /No se pudo cargar esta sección.*Cerrar.*Reintentar/);
  error.props.onClose();
  assert.ok(closed);
  assert.equal(render(name, false), null);
  error.props.onRetry();
  const retry = render(name, true);
  assert.notEqual(retry.key, original.key);
  assert.notEqual(retry.props.children.props.children.type, original.props.children.props.children.type);
});

async function renderComplete(view: ReactElement) {
  const output = new PassThrough();
  const errors: unknown[] = [];
  const { pipe } = renderToPipeableStream(
    createElement(Fragment, null, createElement('main', null, 'Menú del juego'), view),
    { onAllReady() { pipe(output); }, onError(error) { errors.push(error); } }
  );
  let html = '';
  for await (const chunk of output) html += chunk.toString();
  assert.deepEqual(errors, []);
  return html;
}

test('each real lazy promise handles a rejected first import without breaking the surrounding tree and retries', async () => {
  for (const name of ['GoogleDriveModal', 'SightingSimulationModal', 'TriviaAndBirdGuideModal']) {
    const downloads: string[] = [];
    const render = harness(path => {
      downloads.push(path);
      if (downloads.length === 1) throw new TypeError('Failed to fetch dynamically imported module');
      return { [name]: () => createElement('p', null, 'Sección disponible') };
    });
    const first = render(name, true);
    assert.match(await renderComplete(first), /Menú del juego.*No se pudo cargar esta sección.*Cerrar.*Reintentar/);
    first.props.onRetry();
    assert.match(await renderComplete(render(name, true)), /Menú del juego.*Sección disponible/);
    assert.deepEqual(downloads.map(path => path.split('/').at(-1)), [name, name]);
  }
});
