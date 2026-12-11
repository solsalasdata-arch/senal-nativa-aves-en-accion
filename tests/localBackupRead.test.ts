import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_SIZE_ERROR, MAX_BACKUP_BYTES, readLocalBackup } from '../src/utils/backup';

test('local backup checks size before reading, accepts the boundary, and rejects empty input', async () => {
  let called = false;
  const file = { size: MAX_BACKUP_BYTES + 1, async text() { called = true; return '{"xp":12}'; } };
  assert.deepEqual(await readLocalBackup(file), { ok: false, error: BACKUP_SIZE_ERROR });
  assert.equal(called, false);
  const parsed = await readLocalBackup({ ...file, size: MAX_BACKUP_BYTES });
  assert.ok(parsed.ok);
  assert.equal(parsed.profile.xp, 12);
  assert.deepEqual(await readLocalBackup({ size: 0, async text() { return ''; } }), {
    ok: false, error: 'JSON de respaldo corrupto.'
  });
});
