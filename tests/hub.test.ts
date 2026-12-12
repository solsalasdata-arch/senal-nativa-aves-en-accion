import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Screen4MainHub, HubSheet } from '../src/components/Screen4MainHub';
import { MiroFlowAndAvatarModal } from '../src/components/MiroFlowAndAvatarModal';
import { createDefaultProfile } from '../src/utils/storage';

const noop = () => {};
const playerProfile = createDefaultProfile('Ana');
const props = {
  playerProfile, missions: playerProfile.missions, hubSheet: null as HubSheet,
  onHubSheetChange: noop, onOpenOptions: noop, onOpenTips: noop, onOpenMap: noop,
  onOpenShop: noop, onOpenBirds: noop, onOpenSighting: noop, onOpenCompanionPhoto: noop,
  onOpenJournal: noop, onOpenDrive: noop, onOpenSquadsAndSeasons: noop,
  onOpenMiroAvatar: noop, onChangePlayer: noop, onBackToSplash: noop,
};
const render = (overrides: Partial<typeof props> = {}) => renderToStaticMarkup(React.createElement(Screen4MainHub, { ...props, ...overrides }));

test('hub exposes four named navigation actions, profile stats and mission progress', () => {
  const html = render();
  assert.match(html, /<main[^>]+id="contenido-principal"[^>]+tabindex="-1"/);
  for (const text of ['Navegación principal', 'Explorar', 'Escanear', 'Mis aves', 'Mi progreso', 'Más opciones', 'Escuchar al tucán', 'Objetivo de hoy', 'Ver misiones']) assert.ok(html.includes(text));
  assert.match(html, /0 XP/);
  assert.match(html, /Descargar paquete de campo \(offline\)/);
  assert.doesNotMatch(html, /animate-(float|pulse)/);
  assert.doesNotMatch(html, /FLUJO MIRO/);
});

test('hub sheets have labelled dialogs and preserve routes, stats and locked badge text', () => {
  const more = render({ hubSheet: 'more' });
  for (const text of ['role="dialog"', 'aria-modal="true"', 'aria-labelledby="hub-sheet-title"', 'Actividades', 'Cuenta y datos', 'Cambiar ave compañera / foto', 'Sincronizar con Google Drive', 'Opciones y sonido']) assert.ok(more.includes(text));
  const progress = render({ hubSheet: 'progress' });
  for (const text of ['Observaciones reales', 'Descubrimientos MindAR', 'Estaciones completadas', 'Fotos guardadas', 'Respaldo y recuperación', 'Pendiente', 'Ver diario de campo', 'Perfil y avatar', 'Recompensas / tienda']) assert.ok(progress.includes(text));
  assert.equal((progress.match(/Pendiente/g) ?? []).length, 3);
  const earned = render({ hubSheet: 'progress', playerProfile: { ...playerProfile, hasRisingObserverBadge: true } });
  assert.match(earned, /Conseguida/);
});

test('missions preserve supplied rewards and handle empty mission lists without invalid progress', () => {
  const html = render({ hubSheet: 'missions' });
  for (const mission of playerProfile.missions) {
    assert.ok(html.includes(mission.title));
    assert.ok(html.includes(`+${mission.xpReward} XP`));
  }
  assert.match(html, /Ir a escanear/);
  const empty = render({ hubSheet: 'missions', missions: [] });
  assert.match(empty, /Sin misiones por ahora/);
  assert.doesNotMatch(empty, /NaN|Infinity/);
});

test('Miro architecture requires both a development build and ?admin, even with a direct initial-mode request', async () => {
  const miroProps = {
    isOpen: true, initialMode: 'miro_flow' as const, onClose: noop,
    activeProfile: playerProfile, profiles: [playerProfile], onSelectProfile: noop,
    onSelectCompanionBird: noop, onUpdateAvatar: noop, onNavigateToScreen: noop,
    onOpenMap: noop, onOpenSighting: noop, onOpenBirds: noop,
    onOpenShop: noop, onOpenSquads: noop, onOpenQuiz: noop,
  };
  const require = createRequire(import.meta.url);
  const loadMode = async (dev: boolean) => {
    const bundle = await build({
      entryPoints: [fileURLToPath(new URL('../src/components/MiroFlowAndAvatarModal.tsx', import.meta.url))],
      bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external',
      define: { 'import.meta.env': JSON.stringify({ DEV: dev }) }
    });
    const module = { exports: {} as { MiroFlowAndAvatarModal: typeof MiroFlowAndAvatarModal } };
    new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
    return module.exports.MiroFlowAndAvatarModal;
  };
  const [DevMiro, ProductionMiro] = await Promise.all([loadMode(true), loadMode(false)]);
  const publicView = renderToStaticMarkup(React.createElement(DevMiro, miroProps));
  assert.doesNotMatch(publicView, /FLUJO MIRO|ARQUITECTURA OFICIAL DEL PROYECTO/);
  assert.match(publicView, /ESTUDIO 3D/);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '?admin' } });
  try {
    const adminView = renderToStaticMarkup(React.createElement(DevMiro, miroProps));
    assert.match(adminView, /FLUJO MIRO/);
    assert.match(adminView, /ARQUITECTURA OFICIAL DEL PROYECTO/);
    const productionView = renderToStaticMarkup(React.createElement(ProductionMiro, miroProps));
    assert.doesNotMatch(productionView, /FLUJO MIRO|ARQUITECTURA OFICIAL DEL PROYECTO/);
    assert.match(productionView, /ESTUDIO 3D/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'location', descriptor);
    else delete (globalThis as { location?: unknown }).location;
  }
});
