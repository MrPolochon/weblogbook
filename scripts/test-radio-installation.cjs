const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');
const ts = require('typescript');

function startup(primary) {
  const app = new EventEmitter(); let quit = 0, ready = null, windows = 0, restored = 0, shown = 0, focused = 0;
  Object.assign(app, { requestSingleInstanceLock: () => primary, quit: () => quit++, whenReady: () => ({ then: fn => { ready = fn; } }), getVersion: () => '1.5.8' });
  let window;
  class BrowserWindow extends EventEmitter {
    constructor() {
      super(); windows++; window = this;
      this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, openDevTools() {} });
    }
    static getAllWindows() { return window ? [window] : []; }
    loadURL() {} isDestroyed() { return false; } isMinimized() { return true; }
    restore() { restored++; } show() { shown++; } focus() { focused++; }
  }
  const deps = {
    electron: { app, BrowserWindow, Menu: { setApplicationMenu() {}, buildFromTemplate: value => value } },
    './startup': { StartupGate: class {}, startupUrl: 'data:text/html,startup' },
    './ptt': { installPtt() {} },
    './updates': { installDesktopUpdates: () => ({ install() {}, check() {} }) },
  };
  const mod = { exports: {} }; const code = ts.transpileModule(fs.readFileSync('vhf-radio-app/electron/main.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  new Function('require', 'module', 'exports', '__dirname', code)(name => deps[name] || require(name), mod, mod.exports, 'C:/app');
  return { app, runReady: () => ready?.(), counts: () => ({ quit, windows, restored, shown, focused }) };
}
test('second launch exits without another window or update manager', () => {
  const h = startup(false); h.runReady(); h.app.emit('activate');
  assert.deepEqual(h.counts(), { quit: 1, windows: 0, restored: 0, shown: 0, focused: 0 });
});
test('second instance restores and focuses the original radio', () => {
  const h = startup(true); h.runReady(); h.app.emit('second-instance');
  assert.deepEqual(h.counts(), { quit: 0, windows: 1, restored: 1, shown: 1, focused: 1 });
});
