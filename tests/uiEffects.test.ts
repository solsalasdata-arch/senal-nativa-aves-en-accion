import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import React, { type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultProfile } from '../src/utils/storage';
import { buildBackup } from '../src/utils/backup';
import { SAVE_ERROR } from '../src/utils/profileActions';
import type { PlayerProfile } from '../src/types/game';
import type { MindARActionResult } from '../src/utils/mindarProgress';
import { CATALOG_BIRDS_DATA, TRIVIA_QUESTIONS } from '../src/data/birdsData';
import { soundManager } from '../src/utils/audio';

type Deps = readonly unknown[];
type Cleanup = () => void;
type Render = () => ReactNode | Promise<ReactNode>;
const matches = (a: Deps | undefined, b: Deps | undefined) => a && b &&
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

function mount(render: Render, commit?: (tree: ReactNode) => void) {
  const cells = new Map<number, unknown>();
  const effects = new Map<number, { deps: Deps | undefined; cleanup?: Cleanup | void }>();
  let cursor = 0;
  let afterCommit: (() => void)[] = [];
  const hooks = {
    useState<T>(initial: T | (() => T)) {
      const i = cursor++;
      if (!cells.has(i)) cells.set(i, typeof initial === 'function' ? (initial as () => T)() : initial);
      return [cells.get(i), (next: T | ((previous: T) => T)) =>
        cells.set(i, typeof next === 'function' ? (next as (previous: T) => T)(cells.get(i) as T) : next)];
    },
    useRef(initial: unknown) {
      const i = cursor++;
      if (!cells.has(i)) cells.set(i, { current: initial });
      return cells.get(i);
    },
    useEffect(effect: () => Cleanup | void, deps?: Deps) {
      const i = cursor++;
      if (matches(effects.get(i)?.deps, deps)) return;
      afterCommit.push(() => {
        effects.get(i)?.cleanup?.();
        effects.set(i, { deps, cleanup: effect() });
      });
    },
    useCallback<T>(value: T, deps: Deps) {
      const i = cursor++;
      const previous = cells.get(i) as { value: T; deps: Deps } | undefined;
      if (previous && matches(previous.deps, deps)) return previous.value;
      cells.set(i, { value, deps });
      return value;
    },
  };
  return {
    update() {
      cursor = 0;
      afterCommit = [];
      Object.assign(globalThis, { testUIHooks: hooks });
      const tree = render();
      assert.ok(!(tree instanceof Promise), 'fixture only supports synchronous renders');
      commit?.(tree);
      afterCommit.forEach(effect => effect());
      return tree;
    },
    unmount() {
      effects.forEach(({ cleanup }) => cleanup?.());
      Reflect.deleteProperty(globalThis, 'testUIHooks');
    },
  };
}

const harnessReact = `
  import React from ${JSON.stringify(import.meta.resolve('react'))};
  export default React;
  export const useState = (...args) => globalThis.testUIHooks.useState(...args);
  export const useRef = (...args) => globalThis.testUIHooks.useRef(...args);
  export const useEffect = (...args) => globalThis.testUIHooks.useEffect(...args);
  export const useLayoutEffect = (...args) => globalThis.testUIHooks.useEffect(...args);
  export const useCallback = (...args) => globalThis.testUIHooks.useCallback(...args);
  export const useContext = () => ({lang: 'es', tx: (es) => es});
  export const createContext = React.createContext;
`;
const language = `export const useLanguage = () => ({ tx: (es) => es });`;
const driveClient = `
  export const initAuth = () => () => {};
  export const googleSignIn = async () => ({ user: { displayName: 'Ana', email: 'ana@example.test' } });
  export const getAccessToken = async () => 'local-test-token';
  export const listDriveFiles = async () => [globalThis.testDriveFile];
  export const getDriveFileContent = async () => globalThis.testDriveContent;
  export const isManagedDriveFile = () => true;
  export const logout = async () => {};
  export const createDriveFile = (...args) => globalThis.testDriveWrites('create', ...args);
  export const updateDriveFileContent = (...args) => globalThis.testDriveWrites('update', ...args);
  export const deleteDriveFile = (...args) => globalThis.testDriveWrites('delete', ...args);
`;
const asModule = (source: string) => ({ shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` });
const loader = registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? '';
    if (specifier === 'react' && /\/(SightingSimulationModal|FieldPackageDownload|GoogleDriveModal|TriviaAndBirdGuideModal|i18n|useModalEscape)\.tsx?$/.test(parent)) {
      return asModule(harnessReact);
    }
    if (specifier === '../utils/i18n' && /\/(SightingSimulationModal|FieldPackageDownload)\.tsx$/.test(parent)) {
      return asModule(language);
    }
    if (specifier === '../utils/googleDrive' && parent.endsWith('/GoogleDriveModal.tsx')) return asModule(driveClient);
    return next(specifier, context);
  },
});
const [{ SightingSimulationModal }, { FieldPackageDownload }, { GoogleDriveModal }, { TriviaAndBirdGuideModal }] = await Promise.all([
  import('../src/components/SightingSimulationModal'), import('../src/components/FieldPackageDownload'),
  import('../src/components/GoogleDriveModal'), import('../src/components/TriviaAndBirdGuideModal'),
]).finally(() => loader.deregister());

type NodeProps = { children?: ReactNode; onClick?: () => void | Promise<void> };
function find(node: ReactNode, predicate: (element: ReactElement<NodeProps>) => boolean): ReactElement<NodeProps> | undefined {
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  if (!React.isValidElement<NodeProps>(node)) return;
  return predicate(node) ? node : find(node.props.children, predicate);
}
function actionByText(node: ReactNode, text: string) {
  function label(children: ReactNode): string {
    if (typeof children === 'string' || typeof children === 'number') return String(children);
    if (Array.isArray(children)) return children.map(label).join('');
    return React.isValidElement<NodeProps>(children) ? label(children.props.children) : '';
  }
  const action = find(node, element => typeof element.props.onClick === 'function' &&
    (label(element.props.children).trim() === text ||
      !!find(element.props.children, child => label(child.props.children).trim() === text)));
  assert.ok(action?.props.onClick, `Missing action: ${text}`);
  return action.props.onClick;
}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function browser(t: TestContext) {
  const storage = new Map<string, string>();
  const timers = new Map<number, () => void>();
  let id = 0;
  const confirms: string[] = [];
  let accepted = false;
  const window = Object.assign(new EventTarget(), {
    setTimeout(callback: () => void) { timers.set(++id, callback); return id; },
    clearTimeout(key: number) { timers.delete(key); },
    confirm(message: string) { confirms.push(message); return accepted; },
    localStorage: { getItem: (key: string) => storage.get(key) ?? null },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
    },
  });
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  const cleanup: Cleanup[] = [];
  t.after(() => {
    try { cleanup.forEach(fn => fn()); }
    finally {
      if (before) Object.defineProperty(globalThis, 'window', before);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });
  return {
    window, storage, timers, confirms, cleanup, accept: (value: boolean) => { accepted = value; },
    runTimer() {
      const pending = timers.entries().next().value;
      assert.ok(pending, 'No scheduled timer to run');
      const [key, callback] = pending;
      timers.delete(key);
      callback();
    },
  };
}

const registered = (): MindARActionResult => ({ saved: true, status: 'registered' });
const props = {
  isOpen: true, playerProfile: createDefaultProfile('Ana'), onSightingSuccess() {},
  onOpenQuizConsignas() {}, onMindARRegister: registered, onMindARComplete: registered,
  onMindARRetrySave: () => true, onMindARJournal() {},
};
const guideProps = {
  isOpen: true, playerProfile: props.playerProfile, onClose() {}, onUnlockSilhouette() {},
  onUnlockAcoustic() {}, onAddJournalEntry() {}, questionsAnsweredCount: 0, onQuestionsAnsweredUpdate() {},
};

test('scanner falls back to consent even after the tutorial; only acceptance reaches the camera', async t => {
  const env = browser(t);
  env.storage.set('senial_nativa_xr_tutorial_seen_v1', '1');
  const network = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, '/ar/targets.mind');
    return new Response(null, { status: 404 });
  });
  let open = true;
  const scanner = mount(() => SightingSimulationModal({ ...props, isOpen: open, onClose: () => { open = false; } }));
  env.cleanup.push(scanner.unmount);
  scanner.update();
  await flush();
  const consentView = () => scanner.update() as ReactElement<{ onDecline: () => void; onAccept: () => void }>;
  const consent = consentView();
  assert.match(renderToStaticMarkup(consent), /Salir sin enviar imágenes/);
  assert.equal(env.timers.size, 0);
  consent.props.onDecline();
  assert.equal(scanner.update(), null);
  assert.equal(env.timers.size, 0);
  open = true;
  scanner.update();
  await flush();
  consentView().props.onAccept();
  await flush();
  assert.equal(network.mock.callCount(), 2);
  assert.match(renderToStaticMarkup(scanner.update()), /No se pudo abrir la cámara/);
  assert.ok([...env.storage.values()].includes('accepted'));
  open = false;
  scanner.update();
  open = true;
  scanner.update();
  await flush();
  assert.equal(network.mock.callCount(), 3);
  assert.doesNotMatch(renderToStaticMarkup(scanner.update()), /Salir sin enviar imágenes/);
});

test('when MindAR is ready, scanner goes straight to the local viewer without consent or scan work', async t => {
  const env = browser(t);
  const network = t.mock.method(globalThis, 'fetch', async () => new Response('targets'));
  const scanner = mount(() => SightingSimulationModal({ ...props, onClose() {} }));
  env.cleanup.push(scanner.unmount);
  scanner.update();
  await flush();
  assert.match(renderToStaticMarkup(scanner.update()), /Visor MindAR de aves/);
  assert.equal(network.mock.callCount(), 1);
  assert.equal(env.timers.size, 0);
  assert.equal(env.storage.size, 0);
});

test('cloud scanner posts a user-selected photo only after consent and handles a rate-limit response', async t => {
  const env = browser(t);
  const jpeg = 'data:image/jpeg;base64,AA==';
  const restore = new Map<string, PropertyDescriptor | undefined>();
  const browserStubs = {
    FileReader: class {
      result = jpeg;
      onload?: () => void;
      readAsDataURL() { this.onload?.(); }
    },
    Image: class {
      naturalWidth = 1024;
      naturalHeight = 640;
      async decode() {}
    },
    document: {
      createElement(element: string) {
        assert.equal(element, 'canvas');
        return { getContext: () => ({ drawImage() {} }), toDataURL: () => jpeg };
      },
    },
  };
  for (const [key, value] of Object.entries(browserStubs)) {
    restore.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  t.after(() => {
    for (const [key, descriptor] of restore) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  env.storage.set('senial_nativa_xr_tutorial_seen_v1', '1');
  const network = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === '/ar/targets.mind') return new Response(null, { status: 404 });
    assert.equal(url, '/api/identify-bird');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(String(options.body)), { image: jpeg });
    return new Response(null, { status: 429 });
  });
  const scanner = mount(() => SightingSimulationModal({ ...props, onClose() {} }));
  env.cleanup.push(scanner.unmount);
  scanner.update();
  await flush();
  const consent = scanner.update() as ReactElement<{ onAccept: () => void }>;
  assert.equal(network.mock.callCount(), 1);
  consent.props.onAccept();
  await flush();
  const input = find(scanner.update(), node => node.type === 'input' &&
    (node.props as NodeProps & { type?: string }).type === 'file') as ReactElement<{
      onChange: (event: { target: { files: File[] } }) => void;
    }>;
  input.props.onChange({ target: { files: [new File(['photo'], 'bird.jpg', { type: 'image/jpeg' })] } });
  env.runTimer();
  await flush();
  assert.equal(network.mock.callCount(), 2);
  assert.match(renderToStaticMarkup(scanner.update()), /Hay muchas consultas/);
});

test('field-package UI requests the worker only on click, announces progress and allows retry', async t => {
  const before = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  let channel: MessagePort | undefined;
  const message = t.mock.fn((data: unknown, ports: MessagePort[]) => {
    assert.deepEqual(data, { type: 'DOWNLOAD_FIELD_PACKAGE' });
    channel = ports[0];
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
    async getRegistration() { return { active: { postMessage: message } }; },
  } });
  t.after(() => {
    channel?.close();
    if (before) Object.defineProperty(navigator, 'serviceWorker', before);
    else Reflect.deleteProperty(navigator, 'serviceWorker');
  });
  const app = mount(FieldPackageDownload);
  t.after(app.unmount);
  const button = () => find(app.update(), node => typeof node.props.onClick === 'function')!;
  assert.equal(message.mock.callCount(), 0);
  await button().props.onClick!();
  assert.equal(message.mock.callCount(), 1);
  assert.match(renderToStaticMarkup(app.update()), /Preparando descarga/);
  const update = async (status: string, completed: number, expected: RegExp) => {
    channel!.postMessage({ status, completed, total: 3 });
    for (let i = 0; i < 25; i++) {
      await flush();
      if (expected.test(renderToStaticMarkup(app.update()))) return;
    }
    assert.match(renderToStaticMarkup(app.update()), expected);
  };
  await update('progress', 1, /Guardando recursos: 1 de 3/);
  await update('error', 1, /No se pudo completar la descarga/);
  channel!.close();
  await button().props.onClick!();
  assert.equal(message.mock.callCount(), 2);
  await update('complete', 3, /Paquete de campo listo/);
});

test('Drive shows a restore preview, calls the profile save only on confirmation, and announces failures', async t => {
  const env = browser(t);
  const profile = createDefaultProfile('Ana');
  const backup = { ...createDefaultProfile('Luz'), xp: 120 };
  Object.assign(globalThis, {
    testDriveFile: { id: 'backup-luz', name: 'Senal_Nativa_Perfil_Luz.json', mimeType: 'application/json' },
    testDriveContent: JSON.stringify(buildBackup(backup)),
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'testDriveFile');
    Reflect.deleteProperty(globalThis, 'testDriveContent');
  });
  const imported: Partial<PlayerProfile>[] = [];
  let succeeds = true;
  const app = mount(() => GoogleDriveModal({
    isOpen: true, onClose() {}, activeProfile: profile,
    onRestoreProfileData(data) {
      imported.push(data);
      return succeeds ? { saved: true, status: 'saved' } : { saved: false, status: 'error', error: SAVE_ERROR };
    },
  }));
  env.cleanup.push(app.unmount);
  const signIn = find(app.update(), node => node.type === 'button' &&
    !!find(node.props.children, label => label.props.children === 'Sign in with Google'));
  assert.ok(signIn?.props.onClick, 'Google sign-in action');
  await signIn.props.onClick();
  const restore = () => find(app.update(), node =>
    (node.props as NodeProps & { title?: string }).title === 'Restaurar este respaldo en el perfil activo')!.props.onClick!();
  await restore();
  assert.equal(imported.length, 0);
  assert.match(env.confirms[0], /Ana.*Luz.*XP: 0 → 120.*no incluye fotografías/s);
  env.accept(true);
  await restore();
  assert.equal(imported.length, 1);
  assert.equal(imported[0].xp, 120);
  assert.match(renderToStaticMarkup(app.update()), /role="status".*importados/s);
  succeeds = false;
  await restore();
  assert.match(renderToStaticMarkup(app.update()), /role="alert"[^>]*>(?!<\/div>)/);
  Object.assign(globalThis, { testDriveContent: '{ invalid' });
  await restore();
  assert.equal(imported.length, 2);
  assert.equal(env.confirms.length, 3);
});

test('Drive export and deletion require confirmation before an existing file is modified', async t => {
  const env = browser(t);
  const file = { id: 'existing', name: 'Senal_Nativa_Perfil_Ana.json', mimeType: 'application/json' };
  const writes: string[][] = [];
  Object.assign(globalThis, {
    testDriveFile: file,
    testDriveWrites(action: string, ...args: string[]) {
      writes.push([action, ...args]);
      if (action === 'delete') throw new Error('Drive no disponible');
      return { name: action === 'create' ? args[0] : file.name };
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'testDriveFile');
    Reflect.deleteProperty(globalThis, 'testDriveWrites');
  });
  const modal = mount(() => GoogleDriveModal({
    isOpen: true, onClose() {}, activeProfile: createDefaultProfile('Ana'), onRestoreProfileData() {},
  }));
  env.cleanup.push(modal.unmount);
  const click = (text: string) => actionByText(modal.update(), text)();
  await click('Sign in with Google');
  await click('Reporte Diario (.TXT)');
  assert.deepEqual(writes[0].slice(0, 2), ['create', 'Diario_Cientifico_Schuel_Ana.txt']);
  await click('Respaldo de progreso (.JSON) · sin fotos');
  assert.match(renderToStaticMarkup(modal.update()), /¿Actualizar archivo existente\?/);
  assert.equal(writes.length, 1);
  await click('Cancelar');
  assert.equal(writes.length, 1);
  await click('Respaldo de progreso (.JSON) · sin fotos');
  await click('Sí, Actualizar');
  assert.deepEqual(writes[1].slice(0, 2), ['update', file.id]);
  assert.equal(JSON.parse(writes[1][2]).profile.name, 'Ana');
  const remove = find(modal.update(), node =>
    (node.props as NodeProps & { 'aria-label'?: string })['aria-label'] === 'Eliminar de Google Drive');
  assert.ok(remove?.props.onClick);
  await remove.props.onClick();
  assert.match(renderToStaticMarkup(modal.update()), /¿Eliminar archivo de Google Drive\?/);
  assert.equal(writes.length, 2);
  await click('Sí, Eliminar');
  assert.deepEqual(writes[2], ['delete', file.id]);
  assert.match(renderToStaticMarkup(modal.update()), /role="alert"[^>]*>.*Drive no disponible/s);
  await click('Salir');
  assert.match(renderToStaticMarkup(modal.update()), /Conecta tu Google Drive/);
});

test('trivia reports incorrect answers without credit, retries failed saves, then completes and restarts', async t => {
  const env = browser(t);
  let progress = 0;
  let savingAllowed = false;
  const guide = mount(() => TriviaAndBirdGuideModal({
    isOpen: true, playerProfile: props.playerProfile, initialTab: 'trivia',
    onClose() {}, onUnlockSilhouette() {}, onUnlockAcoustic() {}, onAddJournalEntry() {},
    questionsAnsweredCount: progress,
    onQuestionsAnsweredUpdate(next) {
      if (!savingAllowed) return { saved: false, status: 'error' };
      progress = next;
      return { saved: true, status: 'saved' };
    },
  }));
  env.cleanup.push(guide.unmount);
  guide.update();
  const element = () => renderToStaticMarkup(guide.update());
  const click = (text: string) => actionByText(guide.update(), text)();
  for (const [index, q] of TRIVIA_QUESTIONS.entries()) {
    assert.match(element(), new RegExp(`PREGUNTA ${index + 1} DE 5`));
    await click(q.options[index === 0 ? (q.correctIndex + 1) % q.options.length : q.correctIndex]);
    await click('CONFIRMAR RESPUESTA');
    if (index === 0) {
      assert.equal(progress, 0);
      assert.match(element(), /REPASO BIOLÓGICO/);
    } else {
      if (index === 1) {
        assert.equal(progress, 0);
        assert.match(element(), /No se pudo guardar/);
        savingAllowed = true;
        await click('CONFIRMAR RESPUESTA');
      }
      assert.match(element(), /RESPUESTA CORRECTA/);
      assert.equal(progress, index);
    }
    await click(index < TRIVIA_QUESTIONS.length - 1 ? 'SIGUIENTE PREGUNTA' : 'VER RESULTADOS FINALES');
  }
  assert.match(element(), /Cuestionario Completado/);
  assert.match(element(), /Aciertos acumulados: 4\/5/);
  assert.match(element(), /Podés repasar la trivia/);
  assert.doesNotMatch(element(), /Has respondido correctamente las preguntas/);
  await click('Repasar Trivia');
  assert.match(element(), /PREGUNTA 1 DE 5/);
});

test('an unlocked catalog photo is lazy and decoded asynchronously, while the featured bird stays eager', t => {
  const env = browser(t);
  const bird = CATALOG_BIRDS_DATA.find(item => item.catalogNumber === '001')!;
  const guide = mount(() => TriviaAndBirdGuideModal({
    ...guideProps, playerProfile: { ...props.playerProfile, unlockedSilhouettes: [bird.id] },
  }));
  env.cleanup.push(guide.unmount);
  const html = renderToStaticMarkup(guide.update());
  assert.match(html, /alt="Chingolo" loading="lazy" decoding="async"/);
  assert.match(html, /alt="Chinchero Chico" decoding="async"/);
});

test('bird guide can save an observation from an unlocked technical sheet and can retry a failed save', async t => {
  const env = browser(t);
  const bird = CATALOG_BIRDS_DATA.find(item => item.catalogNumber === '001')!;
  const inputs: unknown[] = [];
  let saveOK = false;
  const guide = mount(() => TriviaAndBirdGuideModal({
    ...guideProps, playerProfile: { ...props.playerProfile, completedCheckpoints: [1], unlockedSilhouettes: [bird.id] },
    onAddJournalEntry(entry) {
      inputs.push(entry);
      return { saved: saveOK, status: saveOK ? 'saved' : 'error' };
    },
  }));
  env.cleanup.push(guide.unmount);
  const click = (text: string) => actionByText(guide.update(), text)();
  assert.match(renderToStaticMarkup(guide.update()), /<button[^>]*>[^<]*<span[^>]*>Abrir ficha de Chingolo/);
  await click('Abrir ficha de Chingolo');
  assert.match(renderToStaticMarkup(guide.update()), /FICHA TÉCNICA.*Chingolo/s);
  assert.match(renderToStaticMarkup(guide.update()), /role="dialog" aria-modal="true" aria-labelledby="bird-sheet-title"/);
  assert.match(renderToStaticMarkup(guide.update()), /<div inert=""/);
  await click('Registrar en Diario de Campo (4 Toques)');
  assert.match(renderToStaticMarkup(guide.update()), /role="dialog" aria-modal="true" aria-labelledby="bird-observation-title"/);
  assert.doesNotMatch(renderToStaticMarkup(guide.update()), /id="bird-sheet-title"/);
  await click('Alimentándose');
  await click('Guardar observación');
  assert.match(renderToStaticMarkup(guide.update()), /aria-labelledby="bird-observation-title".*No se pudo guardar/s);
  assert.equal(inputs.length, 1);
  assert.match(renderToStaticMarkup(guide.update()), /REGISTRO CIENTÍFICO/);
  saveOK = true;
  await click('Guardar observación');
  assert.deepEqual(inputs[1], inputs[0]);
  assert.partialDeepStrictEqual(inputs[1], {
    source: 'field', speciesId: bird.id, behavior: 'Alimentándose', evidence: 'declared',
  });
  assert.doesNotMatch(renderToStaticMarkup(guide.update()), /REGISTRO CIENTÍFICO/);
  assert.doesNotMatch(renderToStaticMarkup(guide.update()), /<div inert=""/);
});

test('locked birds have a named keyboard action that opens a separate silhouette dialog', async t => {
  const env = browser(t);
  const guide = mount(() => TriviaAndBirdGuideModal(guideProps));
  env.cleanup.push(guide.unmount);
  const html = renderToStaticMarkup(guide.update());
  assert.match(html, /<button[^>]*>[^<]*<span[^>]*>Resolver silueta #002/);
  await actionByText(guide.update(), 'Resolver silueta #002')();
  assert.match(renderToStaticMarkup(guide.update()), /role="dialog" aria-modal="true" aria-labelledby="bird-silhouette-title"/);
  assert.match(renderToStaticMarkup(guide.update()), /SILUETA MISTERIOSA.*#002/s);
});

test('registering from the journal requires choosing the observed species', async t => {
  const env = browser(t);
  const entries: unknown[] = [];
  const guide = mount(() => TriviaAndBirdGuideModal({
    ...guideProps, initialTab: 'journal', onAddJournalEntry: entry => { entries.push(entry); },
  }));
  env.cleanup.push(guide.unmount);
  guide.update();
  type RegisterProps = NodeProps & { onRegister: () => void };
  const journal = find(guide.update(), node => typeof (node.props as RegisterProps).onRegister === 'function');
  assert.ok(journal);
  (journal.props as RegisterProps).onRegister();
  const form = guide.update();
  assert.match(renderToStaticMarkup(form), /<option value=""[^>]*selected="">Elegí una especie/);
  assert.match(renderToStaticMarkup(form), /<button[^>]*disabled=""[^>]*>.*Guardar observación/s);
  await actionByText(form, 'Guardar observación')();
  assert.deepEqual(entries, []);
  type SpeciesProps = NodeProps & { id: string; onChange: (event: { target: { value: string } }) => void };
  const species = find(form, node => node.type === 'select' && (node.props as SpeciesProps).id === 'observation-species');
  assert.ok(species);
  const bird = CATALOG_BIRDS_DATA[0];
  (species.props as SpeciesProps).onChange({ target: { value: bird.id } });
  await actionByText(guide.update(), 'Guardar observación')();
  assert.partialDeepStrictEqual(entries, [{ speciesId: bird.id, birdName: bird.commonName, stratum: bird.stratum }]);

  (journal.props as RegisterProps).onRegister();
  await actionByText(guide.update(), 'En Vuelo')();
  const otherBird = CATALOG_BIRDS_DATA[1];
  for (const chosen of [bird, otherBird]) {
    const picker = find(guide.update(), node => node.type === 'select' && (node.props as SpeciesProps).id === 'observation-species');
    assert.ok(picker);
    (picker.props as SpeciesProps).onChange({ target: { value: chosen.id } });
  }
  await actionByText(guide.update(), 'Guardar observación')();
  assert.partialDeepStrictEqual(entries.at(-1), { speciesId: otherBird.id, stratum: 'En Vuelo' });

  (journal.props as RegisterProps).onRegister();
  const freshPicker = find(guide.update(), node => node.type === 'select' && (node.props as SpeciesProps).id === 'observation-species');
  assert.ok(freshPicker);
  (freshPicker.props as SpeciesProps).onChange({ target: { value: bird.id } });
  await actionByText(guide.update(), 'Guardar observación')();
  assert.partialDeepStrictEqual(entries.at(-1), { speciesId: bird.id, stratum: bird.stratum });
});

test('Escape from an observation opened through a species sheet returns focus to the original card', async t => {
  const env = browser(t);
  const doc = { activeElement: null as unknown };
  const control = () => {
    const element = { isConnected: true, tabIndex: 0, matches: () => false, closest: () => null,
      getClientRects: () => [1], focus: () => { doc.activeElement = element; } };
    return element;
  };
  const catalogClose = control(), card = control(), sheetClose = control(), observationClose = control();
  const subdialogs = ['bird-sheet-title', 'bird-observation-title'];
  const active = new Set<object>();
  let title = '';
  const focusCard = card.focus;
  card.focus = () => { if (!title) focusCard(); };
  const guide = mount(() => TriviaAndBirdGuideModal({
    ...guideProps, playerProfile: { ...props.playerProfile, unlockedSilhouettes: [CATALOG_BIRDS_DATA[0].id] },
  }), tree => {
    title = '';
    const current = new Set<object>();
    for (const id of ['bird-guide-title', ...subdialogs]) {
      type DialogProps = NodeProps & { ref: { current: unknown }; 'aria-labelledby': string };
      const dialog = find(tree, node => (node.props as DialogProps)['aria-labelledby'] === id);
      if (!dialog) continue;
      const ref = (dialog.props as DialogProps).ref;
      current.add(ref);
      if (id !== 'bird-guide-title') title = id;
      ref.current ??= {
        ...control(), ownerDocument: doc,
        contains: (element: unknown) => id === 'bird-guide-title' && element !== null,
        querySelectorAll: () => [id === 'bird-guide-title' ? catalogClose
          : title === 'bird-sheet-title' ? sheetClose : observationClose],
        querySelector: () => title === 'bird-sheet-title' ? sheetClose : observationClose,
      };
    }
    for (const ref of active) if (!current.has(ref)) (ref as { current: unknown }).current = null;
    active.clear();
    current.forEach(ref => active.add(ref));
    sheetClose.isConnected = title === 'bird-sheet-title';
    if (doc.activeElement === sheetClose && !sheetClose.isConnected) doc.activeElement = null;
  });
  env.cleanup.push(guide.unmount);
  const catalog = guide.update();
  card.focus();
  await actionByText(catalog, 'Abrir ficha de Chingolo')();
  const sheet = guide.update();
  assert.equal(doc.activeElement, sheetClose);
  await actionByText(sheet, 'Registrar en Diario de Campo (4 Toques)')();
  guide.update();
  assert.equal(doc.activeElement, observationClose);
  const escape = new Event('keydown', { cancelable: true });
  Object.defineProperty(escape, 'key', { value: 'Escape' });
  env.window.dispatchEvent(escape);
  guide.update();
  assert.equal(doc.activeElement, card);
});

test('audio challenge only grants points for a correct answer and stops the recording on close', async t => {
  const env = browser(t);
  const rewards: [string, number][] = [];
  let signal: AbortSignal | undefined;
  t.mock.method(soundManager, 'playBirdSound', (_id: string, onEnd?: () => void, cancel?: AbortSignal) => {
    signal = cancel;
    onEnd?.();
  });
  let open = true;
  const guide = mount(() => TriviaAndBirdGuideModal({
    ...guideProps, isOpen: open, initialTab: 'audio',
    onUnlockAcoustic: (id, xp) => { rewards.push([id, xp]); },
  }));
  env.cleanup.push(guide.unmount);
  guide.update();
  const click = (text: string) => actionByText(guide.update(), text)();
  const bird = CATALOG_BIRDS_DATA.find(item => item.catalogNumber === '007')!;
  await click(`#007 ${bird.commonName}`);
  assert.equal(signal?.aborted, false);
  const wrong = find(guide.update(), node => node.type === 'button' &&
    Array.isArray(node.props.children) &&
    node.props.children[1] === false &&
    CATALOG_BIRDS_DATA.some(candidate => candidate.id !== bird.id &&
      !!find(node.props.children, child => child.props.children === candidate.commonName)));
  assert.ok(wrong?.props.onClick);
  await wrong.props.onClick();
  assert.deepEqual(rewards, []);
  await click('Reintentar');
  await click(bird.commonName);
  assert.deepEqual(rewards, [[bird.id, 50]]);
  assert.match(renderToStaticMarkup(guide.update()), /RECONOCIMIENTO EXITOSO/);
  open = false;
  assert.equal(guide.update(), null);
  assert.equal(signal?.aborted, true);
});
