import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { ToucanMindARViewer } from '../src/components/ToucanMindARViewer';
import { SightingSimulationModal } from '../src/components/SightingSimulationModal';
import { createDefaultProfile } from '../src/utils/storage';
import { registerMindARDiscovery, completeMindARChallenge } from '../src/utils/mindarProgress';
import type { PlayerProfile } from '../src/types/game';
import { CloudRecognitionConsent, hasCloudRecognitionConsent, rememberCloudRecognitionConsent } from '../src/components/CloudRecognitionConsent';

const profile = createDefaultProfile('Ana');
const viewer = readFileSync(new URL('../public/ar/viewer.html', import.meta.url), 'utf8');
const action = () => ({ saved: true, status: 'registered' as const });

test('cloud recognition explains the transfer and offers an explicit alternative', () => {
  const html = renderToStaticMarkup(React.createElement(CloudRecognitionConsent, {
    dialogRef: React.createRef<HTMLDivElement>(), onAccept() {}, onDecline() {},
  }));
  assert.match(html, /aria-labelledby="cloud-recognition-title"/);
  assert.match(html, /MindAR.*dispositivo/);
  assert.match(html, /imágenes.*Gemini de Google/);
  assert.match(html, /Aceptar y usar reconocimiento en la nube/);
  assert.match(html, /Salir sin enviar imágenes/);
});

test('the tutorial is not consent and remembering consent is scoped to session storage', () => {
  const data = new Map([['senial_nativa_xr_tutorial_seen_v1', '1']]);
  const session = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
  assert.equal(hasCloudRecognitionConsent(session), false);
  rememberCloudRecognitionConsent(session);
  assert.equal(hasCloudRecognitionConsent(session), true);
  assert.equal(hasCloudRecognitionConsent({ getItem: () => null }), false);
  const blocked = { getItem() { throw Error('storage disabled'); }, setItem() { throw Error('storage disabled'); } };
  assert.equal(hasCloudRecognitionConsent(blocked), false);
  assert.doesNotThrow(() => rememberCloudRecognitionConsent(blocked));
});
const render = (player: PlayerProfile) => renderToStaticMarkup(React.createElement(ToucanMindARViewer, {
  profile: player, onClose: () => {}, onRegister: action, onComplete: action,
  onRetrySave: () => true, onJournal: () => {},
}));

test('empty scanner starts full-screen with named controls and a polite loading status', () => {
  const html = render(profile);
  for (const text of ['fixed inset-0', 'Salir del escáner', 'Escáner de señales', 'Descubrí aves del parque', 'aria-label="Ayuda"', 'aria-live="polite"', 'Preparando cámara…', 'Visor MindAR de aves']) assert.ok(html.includes(text), `missing: ${text}`);
  assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="mindar-scanner-title"/);
  assert.match(html, /<h2 id="mindar-scanner-title"[^>]*>Escáner de señales<\/h2>/);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /src="\/ar\/viewer\.html"/);
  for (const text of ['targetIndex: 0', 'targetIndex: 1', 'targetIndex: 2', 'targetIndex: 3']) assert.ok(viewer.includes(text), `missing: ${text}`);
  assert.doesNotMatch(html, /Registrar descubrimiento|Responder desafío|Ver mi diario/);
});

test('camera requests an HD preference before MindAR starts and keeps its aspect-ratio sizing', () => {
  const html = viewer;
  assert.match(html, /devices\.getUserMedia/);
  assert.match(html, /ideal:1280/);
  assert.match(html, /ideal:720/);
  assert.doesNotMatch(html, /video\{[^}]*width:100%/);
  assert.doesNotMatch(html, /video\{[^}]*height:100%/);
});

test('registered scanner offers a collapsed accessible sheet and challenge action without reward', () => {
  const registered = { ...profile, ...registerMindARDiscovery(profile, 1).updates };
  const html = render(registered);
  for (const text of ['Tucán Grande', 'Ramphastos toco', 'toucan_guide_portrait.jpg', 'Escuchar canto', 'Ver ficha completa', 'aria-expanded="false"', 'aria-controls="scanner-details"', 'Pasos del descubrimiento', 'Registrar', 'Desafío', 'Responder desafío']) assert.ok(html.includes(text), `missing: ${text}`);
  assert.doesNotMatch(html, /Registrar descubrimiento|Recibir \+40 XP|Ver mi diario/);
});

test('rewarded scanner offers journal access, not duplicate registration or XP', () => {
  const registered = { ...profile, ...registerMindARDiscovery(profile, 1).updates };
  const rewarded = { ...registered, ...completeMindARChallenge(registered, 2).updates };
  const html = render(rewarded);
  assert.match(html, /Ver mi diario/);
  assert.doesNotMatch(html, /Registrar descubrimiento|Responder desafío|Recibir \+40 XP/);
});

test('checking state matches the viewer while a closed sighting modal remains empty', () => {
  const props = {
    isOpen: true, playerProfile: profile, onClose: () => {}, onSightingSuccess: () => {},
    onOpenQuizConsignas: () => {}, onMindARRegister: action, onMindARComplete: action,
    onMindARRetrySave: () => true, onMindARJournal: () => {},
  };
  const html = renderToStaticMarkup(React.createElement(SightingSimulationModal, props));
  assert.match(html, /Preparando escáner…/);
  assert.match(html, /role="status"/);
  assert.match(html, /animate-spin/);
  assert.match(html, />Salir<\/button>/);
  assert.equal(renderToStaticMarkup(React.createElement(SightingSimulationModal, { ...props, isOpen: false })), '');
});
