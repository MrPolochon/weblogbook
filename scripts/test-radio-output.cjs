const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mod = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync('src/lib/radio-output.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports);
const { RadioOutputRouter } = mod.exports;
const target = () => ({ ids: [], async setSinkId(id) { this.ids.push(id); } });

test('chosen output reaches current and future voices, boost context and effects', async () => {
  const changes = [], router = new RadioOutputRouter((id, notice) => changes.push({ id, notice }));
  const voice = target(), boost = target(), effects = target();
  await router.add(voice); await router.add(boost); await router.add(effects);
  await router.select('headset');
  for (const sink of [voice, boost, effects]) assert.equal(sink.ids.at(-1), 'headset');
  const arrival = target(); await router.add(arrival); assert.deepEqual(arrival.ids, ['headset']);
  assert.deepEqual(changes.at(-1), { id: 'headset', notice: '' });
  router.clear(); const reconnect = target(); await router.add(reconnect);
  assert.deepEqual(reconnect.ids, ['headset'], 'frequency changes retain the selected output');
});

test('missing or refused output falls back across every target with an actionable notice', async () => {
  const changes = [], router = new RadioOutputRouter((id, notice) => changes.push({ id, notice }));
  const voice = target(), effects = { async setSinkId(id) { if (id) throw new DOMException('Denied', 'NotAllowedError'); } };
  await router.add(voice); await router.add(effects); await router.select('unavailable');
  assert.equal(voice.ids.at(-1), ''); assert.equal(changes.at(-1).id, ''); assert.ok(changes.at(-1).notice);
  const next = target(); await router.add(next); assert.deepEqual(next.ids, ['']);
});

test('rapid output changes are applied in order; last selection wins', async () => {
  const router = new RadioOutputRouter(() => {}), sink = target(); await router.add(sink);
  await Promise.all([router.select('headphones'), router.select('speakers'), router.select('')]);
  assert.deepEqual(sink.ids, ['', 'headphones', 'speakers', '']);
});

test('disconnect during an asynchronous change does not erase the saved output', async () => {
  const changes = [], router = new RadioOutputRouter((id, notice) => changes.push({ id, notice }));
  let reject;
  const sink = { async setSinkId(id) { if (id) await new Promise((_, fail) => { reject = fail; }); } };
  await router.add(sink); const pending = router.select('headset'); await Promise.resolve();
  router.clear(); reject(new Error('Context closed')); await pending;
  assert.deepEqual(changes.at(-1), { id: 'headset', notice: '' });
});

test('unsupported devices preserve default playback instead of reporting a false selection', async () => {
  const changes = [], router = new RadioOutputRouter((id, notice) => changes.push({ id, notice }));
  await router.add({}); await router.select('headset');
  assert.equal(changes.at(-1).id, ''); assert.ok(changes.at(-1).notice);
  await router.select(''); assert.deepEqual(changes.at(-1), { id: '', notice: '' });
});
