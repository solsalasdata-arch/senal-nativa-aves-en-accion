import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOPES, buildDriveQuery, isManagedDriveFile, checkDriveBackupSize,
  MAX_DRIVE_BACKUP_BYTES, readDriveBackup,
  listDriveFiles, createDriveFile, updateDriveFileContent, getDriveFileContent, deleteDriveFile
} from '../src/utils/googleDrive';

test('Drive uses only per-file access and queries app exports or legacy JSON backups', () => {
  assert.deepEqual(SCOPES, ['https://www.googleapis.com/auth/drive.file']);
  const query = buildDriveQuery();
  assert.match(query, /^trashed = false and \(/);
  assert.match(query, /appProperties has \{ key='app' and value='senal-nativa' \}/);
  assert.match(query, /mimeType = 'application\/json' and name contains 'Senal_Nativa_Perfil_'/);
  assert.equal(buildDriveQuery('   '), query);
  assert.equal(buildDriveQuery(" O'Brien "), query + " and name contains 'O\\'Brien'");
});

test('Drive operations require authentication before any network request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request'); });
  await assert.rejects(listDriveFiles(), /^Error: AUTH_REQUIRED$/);
  await assert.rejects(createDriveFile('backup.json', '{}', 'application/json'), /^Error: AUTH_REQUIRED$/);
  await assert.rejects(updateDriveFileContent('file-id', '{}', 'application/json'), /^Error: AUTH_REQUIRED$/);
  await assert.rejects(getDriveFileContent('file-id'), /^Error: AUTH_REQUIRED$/);
  await assert.rejects(deleteDriveFile('file-id'), /^Error: AUTH_REQUIRED$/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('only active exports marked by the app are eligible for mutation', () => {
  const file = { id: '1', name: 'Senal_Nativa_Perfil_Ana.json', mimeType: 'application/json' };
  assert.equal(isManagedDriveFile(file), false);
  const tagged = { ...file, appProperties: { app: 'senal-nativa' } };
  assert.equal(isManagedDriveFile(tagged), true);
  assert.equal(isManagedDriveFile({ ...tagged, trashed: true }), false);
  assert.equal(isManagedDriveFile({ ...tagged, mimeType: 'image/jpeg' }), false);
});

test('Drive limits known and streamed backup bytes and accepts empty responses', async () => {
  assert.doesNotThrow(() => checkDriveBackupSize(String(MAX_DRIVE_BACKUP_BYTES)));
  assert.throws(() => checkDriveBackupSize(MAX_DRIVE_BACKUP_BYTES + 1), /supera el límite/);
  assert.equal(await readDriveBackup(new Response('{"name":"Ñandú"}')), '{"name":"Ñandú"}');
  assert.equal(await readDriveBackup(new Response()), '');
  await assert.rejects(readDriveBackup(new Response('tiny', {
    headers: { 'Content-Length': String(MAX_DRIVE_BACKUP_BYTES + 1) }
  })), /supera el límite/);
  await assert.rejects(readDriveBackup(new Response(new Uint8Array(MAX_DRIVE_BACKUP_BYTES + 1))), /supera el límite/);
});
