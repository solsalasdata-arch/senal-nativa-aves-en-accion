import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const firebaseOAuth = `
  let listener;
  export const auth = { async signOut() { await listener?.(null); } };
  export function getAuth() { return auth; }
  export function onAuthStateChanged(_auth, callback) {
    listener = callback;
    return () => { listener = undefined; };
  }
  export async function signInWithPopup(_auth, provider) {
    if (!provider.scopes.includes('https://www.googleapis.com/auth/drive.file')) throw Error('Missing scope');
    const user = { displayName: 'Ana' };
    await listener?.(user);
    return { user, credential: { accessToken: 'offline-test-token' } };
  }
  export class GoogleAuthProvider {
    scopes = [];
    addScope(scope) { this.scopes.push(scope); }
    static credentialFromResult(result) { return result.credential; }
  }
`;

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'firebase/auth' && context.parentURL?.endsWith('/src/utils/googleDrive.ts')) {
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(firebaseOAuth)}` };
    }
    return next(specifier, context);
  },
});
const drive = await import('../src/utils/googleDrive').finally(() => hook.deregister());

const managed = {
  id: 'managed', name: 'Senal_Nativa_Perfil_Ana.json', mimeType: 'application/json',
  appProperties: { app: 'senal-nativa' },
};
const legacy = {
  id: 'legacy', name: 'Senal_Nativa_Perfil_Legacy.json', mimeType: 'application/json',
};
const unrelated = { id: 'other', name: 'Notas.json', mimeType: 'application/json' };

test('Drive OAuth keeps the token for the session and sign-out clears it', async () => {
  let failure = 0;
  const connected: string[] = [];
  const unsubscribe = drive.initAuth((_user, token) => connected.push(token), () => failure++);
  try {
    assert.equal(await drive.getAccessToken(), null);
    const result = await drive.googleSignIn();
    assert.equal(result?.user.displayName, 'Ana');
    assert.equal(await drive.getAccessToken(), result?.accessToken);
    assert.equal(failure, 0);
    assert.deepEqual(connected, []);
    await drive.googleSignIn();
    assert.deepEqual(connected, [result?.accessToken]);
    await drive.logout();
    assert.equal(await drive.getAccessToken(), null);
    assert.equal(failure, 1);
  } finally { unsubscribe(); }
});

test('Drive list follows pagination, preserves search, and filters unrelated and trashed files', async t => {
  await drive.googleSignIn();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer offline-test-token');
    const url = new URL(input);
    assert.equal(url.pathname, '/drive/v3/files');
    assert.match(url.searchParams.get('q') ?? '', /name contains 'Ana'/);
    calls++;
    if (calls === 1) {
      assert.equal(url.searchParams.has('pageToken'), false);
      return Response.json({ files: [managed, unrelated], nextPageToken: 'second' });
    }
    assert.equal(url.searchParams.get('pageToken'), 'second');
    return Response.json({ files: [legacy, { ...managed, trashed: true }] });
  });
  assert.deepEqual(await drive.listDriveFiles('Ana'), [managed, legacy]);
  assert.equal(calls, 2);
});

test('Drive download checks metadata before reading backup content', async t => {
  await drive.googleSignIn();
  let metadata = { ...legacy, size: 10 };
  let mediaStatus = 200;
  const mediaCalls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    if (url.searchParams.get('alt') === 'media') {
      mediaCalls.push(url);
      return new Response('{"player":"Ana"}', { status: mediaStatus });
    }
    return Response.json(metadata);
  });
  assert.equal(await drive.getDriveFileContent('legacy'), '{"player":"Ana"}');
  metadata = { ...legacy, size: drive.MAX_DRIVE_BACKUP_BYTES + 1 };
  await assert.rejects(drive.getDriveFileContent('legacy'), /supera el límite/);
  metadata = { ...unrelated, size: 10 };
  await assert.rejects(drive.getDriveFileContent('other'), /no pertenece/);
  assert.equal(mediaCalls.length, 1);
  metadata = { ...legacy, size: 10 };
  mediaStatus = 503;
  await assert.rejects(drive.getDriveFileContent('legacy'), /descargar.*503/);
  mediaStatus = 403;
  await assert.rejects(drive.getDriveFileContent('legacy'), /AUTH_REQUIRED/);
});

test('Drive writes tag new exports and guard changes to existing files with metadata checks', async t => {
  await drive.googleSignIn();
  let file = managed;
  const methods: (string | undefined)[] = [];
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (_input: string, options: RequestInit) => {
    const method = options.method;
    methods.push(method);
    if (!method) return Response.json(file);
    if (status !== 200) return new Response(null, { status });
    if (method === 'POST') {
      assert.match(String(options.body), /"appProperties":\{"app":"senal-nativa"\}/);
      assert.match(String(options.body), /"name":"Senal_Nativa_Perfil_Ana.json"/);
    }
    if (method === 'PATCH') assert.equal(options.body, '{"xp":25}');
    return Response.json(managed);
  });
  assert.deepEqual(await drive.createDriveFile(managed.name, '{}'), managed);
  assert.deepEqual(await drive.updateDriveFileContent(managed.id, '{"xp":25}'), managed);
  await drive.deleteDriveFile(managed.id);
  assert.deepEqual(methods, ['POST', undefined, 'PATCH', undefined, 'DELETE']);
  file = { ...managed, appProperties: { app: 'unrelated' } };
  await assert.rejects(drive.deleteDriveFile(managed.id), /no pertenece/);
  assert.equal(methods.at(-1), undefined);
  file = managed;
  status = 503;
  await assert.rejects(drive.updateDriveFileContent(managed.id, '{"xp":25}'), /actualizar.*503/);
  await assert.rejects(drive.deleteDriveFile(managed.id), /eliminar.*503/);
  await assert.rejects(drive.createDriveFile(managed.name, '{}'), /crear.*503/);
});
