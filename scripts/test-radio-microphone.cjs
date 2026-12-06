const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mod = { exports: {} };
const code = ts.transpileModule(fs.readFileSync('src/lib/radio-microphone.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function('module', 'exports', code)(mod, mod.exports);
const { requestRadioMicrophone, radioMicrophoneError } = mod.exports;

function media(t, getUserMedia) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia } } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'navigator', original); else delete globalThis.navigator; });
}
function capture() {
  const track = { stopped: false, stop() { this.stopped = true; } };
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } };
}

test('selected headset is requested and remains selected when available', async t => {
  const captured = capture(); const requests = [];
  media(t, async options => { requests.push(options); return captured.stream; });
  const result = await requestRadioMicrophone('headset');
  assert.deepEqual(requests[0].audio.deviceId, { exact: 'headset' });
  assert.equal(requests[0].video, false); assert.equal(requests.length, 1);
  assert.equal(result.stream, captured.stream); assert.equal(result.usedDefault, false);
});

test('disconnected headset falls back to the default and reports the change', async t => {
  const captured = capture(); const requests = [];
  media(t, async options => {
    requests.push(options);
    if (options.audio.deviceId) throw new DOMException('Device removed', 'NotFoundError');
    return captured.stream;
  });
  const result = await requestRadioMicrophone('removed');
  assert.equal(requests.length, 2); assert.equal(requests[1].audio, true);
  assert.equal(result.usedDefault, true);
});

test('unsupported processing retries a minimal request without changing the selected headset', async t => {
  const captured = capture(); const requests = [];
  media(t, async options => {
    requests.push(options);
    if (options.audio.channelCount) throw new DOMException('Unsupported processing', 'OverconstrainedError');
    return captured.stream;
  });
  const result = await requestRadioMicrophone('headset');
  assert.equal(requests.length, 2); assert.deepEqual(requests[1].audio, { deviceId: { exact: 'headset' } });
  assert.equal(result.usedDefault, false);
});

test('permission refusal and busy microphones never cause repeated permission requests', async t => {
  let calls = 0, failure = 'NotAllowedError';
  media(t, async () => { calls++; throw new DOMException('Unavailable', failure); });
  await assert.rejects(requestRadioMicrophone('headset'), { name: failure });
  assert.equal(calls, 1);
  failure = 'NotReadableError';
  await assert.rejects(requestRadioMicrophone('headset'), { name: failure });
  assert.equal(calls, 2);
  assert.match(radioMicrophoneError(new DOMException('', 'NotAllowedError')), /Autorise le micro/);
  assert.match(radioMicrophoneError(new DOMException('', 'NotReadableError')), /mode exclusif/);
});

test('canceling while permission is pending stops the late stream', async t => {
  const captured = capture(); let resolve, active = true;
  media(t, () => new Promise(done => { resolve = done; }));
  const pending = requestRadioMicrophone('', () => active);
  active = false; resolve(captured.stream);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(captured.track.stopped, true);
});

test('canceling after device failure prevents any fallback capture', async t => {
  let active = true, calls = 0;
  media(t, async () => { calls++; active = false; throw new DOMException('', 'NotFoundError'); });
  await assert.rejects(requestRadioMicrophone('headset', () => active), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('missing media API gives actionable feedback', async t => {
  media(t, undefined);
  await assert.rejects(requestRadioMicrophone(), /HTTPS/);
});
