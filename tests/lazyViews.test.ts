import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/components/lazyViews.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{
    name: 'lazy-modal-harness',
    setup(builder) {
      builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react-harness', external: true }));
      builder.onResolve({ filter: /^react\/|Modal$|useModalEscape$/ }, args => ({ path: args.path, external: true }));
    }
  }]
});

function harness() {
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
  assert.equal(view(closed).props.isOpen, false);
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
