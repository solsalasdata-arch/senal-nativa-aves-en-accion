import test from 'node:test';
import assert from 'node:assert/strict';
import { soundManager } from '../src/utils/audio';

test('cancelling bird playback pauses its clip and prevents a late failure from playing a fallback', async t => {
  let reject!: (reason: Error) => void;
  let paused = 0;
  class Clip {
    play() { return new Promise<void>((_, fail) => { reject = fail; }); }
    pause() { paused++; }
  }
  const globals = globalThis as unknown as { window?: object; Audio: typeof Audio };
  const { window, Audio: originalAudio } = globals;
  globals.window = {};
  globals.Audio = Clip as unknown as typeof Audio;
  t.after(() => { globals.window = window; globals.Audio = originalAudio; soundManager.stopCurrentAudio(); });
  const fallback = t.mock.method(soundManager, 'playBenteveoCall', () => {});
  const controller = new AbortController();
  soundManager.playBirdSound('007-benteveo', () => assert.fail('cancelled playback ended'), controller.signal);
  controller.abort();
  assert.equal(paused, 1);
  reject(new Error('Network error'));
  await Promise.resolve();
  assert.equal(fallback.mock.callCount(), 0);
});

test('cancelling synthesized playback disconnects only its output, and an already cancelled call does not start', t => {
  const globals = globalThis as unknown as { window?: object };
  const original = globals.window;
  const actions: string[] = [];
  const context = {
    destination: {},
    createGain: () => ({
      connect: () => actions.push('connect'),
      disconnect: () => actions.push('disconnect')
    })
  };
  const manager = soundManager as unknown as { ctx: unknown };
  const previousContext = manager.ctx;
  manager.ctx = context;
  globals.window = {};
  t.after(() => { globals.window = original; manager.ctx = previousContext; });
  const synth = t.mock.method(soundManager, 'playChincheroCall', () => actions.push('play'));
  const controller = new AbortController();
  soundManager.playBirdSound('022-chinchero-chico', undefined, controller.signal);
  controller.abort();
  soundManager.playBirdSound('022-chinchero-chico', undefined, controller.signal);
  assert.deepEqual(actions, ['connect', 'play', 'disconnect']);
  assert.ok(synth.mock.calls[0].arguments[0]);
});
