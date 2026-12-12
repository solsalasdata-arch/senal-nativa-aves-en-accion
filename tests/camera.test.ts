import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { countVideoInputs, requestMobileCameraStream, switchToOtherCamera } from '../src/utils/camera';

function devices(t: TestContext, getUserMedia: MediaDevices['getUserMedia'], enumerateDevices?: MediaDevices['enumerateDevices']) {
  const prior = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia, enumerateDevices } });
  t.after(() => {
    if (prior) Object.defineProperty(navigator, 'mediaDevices', prior);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  });
}

function camera(id: string) {
  let stopped = false;
  const track = { stop: () => { stopped = true; }, getSettings: () => ({ deviceId: id }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, stopped: () => stopped };
}

const rear = { kind: 'videoinput', deviceId: 'rear', label: 'Cámara trasera' } as MediaDeviceInfo;
const front = { kind: 'videoinput', deviceId: 'front', label: 'Cámara frontal' } as MediaDeviceInfo;
const mic = { kind: 'audioinput', deviceId: 'mic', label: 'Micrófono' } as MediaDeviceInfo;

test('rear camera fallback releases current tracks and prefers the labeled rear device', async t => {
  const previous = camera('front');
  const next = camera('rear');
  const video = { srcObject: previous.stream } as HTMLVideoElement;
  const stream = t.mock.fn(async (config?: MediaStreamConstraints) => {
    assert.equal(previous.stopped(), true);
    assert.equal(video.srcObject, null);
    assert.equal(config?.audio, false);
    if ('facingMode' in (config!.video as MediaTrackConstraints)) throw new Error('Constraints unsupported');
    assert.deepEqual(config?.video, { deviceId: { exact: rear.deviceId } });
    return next.stream;
  });
  devices(t, stream, async () => [rear, mic, front]);
  assert.equal(await requestMobileCameraStream('environment', previous.stream, video), next.stream);
  assert.equal(stream.mock.callCount(), 2);
  assert.equal(await countVideoInputs(), 2);
});

test('rear permission failure remains a denial after exact, ideal and unconstrained attempts', async t => {
  const denied = new DOMException('Permission denied', 'NotAllowedError');
  const stream = t.mock.fn(async (_config?: MediaStreamConstraints) => { throw denied; });
  devices(t, stream, async () => { throw denied; });
  await assert.rejects(requestMobileCameraStream('environment', null, null), { name: 'NotAllowedError' });
  assert.deepEqual(stream.mock.calls.map(call => call.arguments[0]), [
    { video: { facingMode: { exact: 'environment' } }, audio: false },
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ]);
  assert.equal(await countVideoInputs(), 0);
});

test('front fallback uses the front device and flip keeps an already-correct stream', async t => {
  const existing = camera('rear');
  const replacement = camera('front');
  const stream = t.mock.fn(async (config?: MediaStreamConstraints) => {
    if ('facingMode' in (config!.video as MediaTrackConstraints)) throw new Error('Constraints unsupported');
    assert.deepEqual(config?.video, { deviceId: { exact: 'front' } });
    return replacement.stream;
  });
  devices(t, stream, async () => [rear, front]);
  assert.equal(await requestMobileCameraStream('user', null, null), replacement.stream);
  assert.equal(await switchToOtherCamera(replacement.stream, 'rear', 'user'), replacement.stream);
  assert.equal(stream.mock.callCount(), 2);
  assert.equal(await switchToOtherCamera(existing.stream, 'rear', 'user'), replacement.stream);
  assert.equal(existing.stopped(), true);
});
