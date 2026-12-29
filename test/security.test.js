const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { escapeHtml, isValidPluginId } = require('../security-utils');

const projectRoot = path.resolve(__dirname, '..');

test('escapes executable markup from untrusted content', () => {
  const payload = '<img src=x onerror="window.__atomic_test = true">';
  const escaped = escapeHtml(payload);
  assert.equal(escaped, '&lt;img src=x onerror=&quot;window.__atomic_test = true&quot;&gt;');
  assert.equal(escaped.includes('<img'), false);
});

test('accepts normal plugin IDs and rejects path traversal', () => {
  for (const pluginId of ['word-counter', 'vendor.plugin_2', 'a']) {
    assert.equal(isValidPluginId(pluginId), true, pluginId);
  }
  for (const pluginId of ['../escape', '../../escape', '/absolute', '.', '..', 'a/b', 'a\\b', '']) {
    assert.equal(isValidPluginId(pluginId), false, pluginId);
  }
});

test('renderer policy blocks eval and inline event handlers', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const renderer = fs.readFileSync(path.join(projectRoot, 'renderer.js'), 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.doesNotMatch(html, /unsafe-eval|\son\w+=/i);
  assert.doesNotMatch(renderer, /\bnew Function\s*\(|\beval\s*\(/);
});

test('marketplace code runs only in the isolated plugin host', () => {
  const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const renderer = fs.readFileSync(path.join(projectRoot, 'renderer.js'), 'utf8');
  const hostHtml = fs.readFileSync(path.join(projectRoot, 'plugin-host.html'), 'utf8');
  const host = fs.readFileSync(path.join(projectRoot, 'plugin-host.js'), 'utf8');

  assert.doesNotMatch(html, /unsafe-eval/);
  assert.match(hostHtml, /script-src 'self' 'unsafe-eval'/);
  const runtimeFrame = renderer.match(/frame\.className = 'plugin-runtime-frame';[\s\S]{0,300}?frame\.setAttribute\('sandbox', '([^']+)'\)/);
  assert.ok(runtimeFrame, 'isolated plugin frame sandbox is configured');
  assert.equal(runtimeFrame[1], 'allow-scripts allow-forms allow-modals');
  assert.doesNotMatch(runtimeFrame[1], /allow-same-origin|allow-popups/);
  assert.match(renderer, /event\.source !== frame\.contentWindow/);
  assert.match(renderer, /message\.token !== entry\.token/);
  assert.match(host, /event\.source !== window\.parent/);
  assert.match(host, /if \(initialized\) return;/);
  assert.doesNotMatch(host, /electronAPI|\brequire\s*\(|\bprocess\./);
});

test('main process enables sandboxing and validates IPC registration', () => {
  const main = fs.readFileSync(path.join(projectRoot, 'main.js'), 'utf8');
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-navigate/);
  assert.match(main, /will-frame-navigate/);
  assert.match(main, /setPermissionCheckHandler/);
  assert.match(main, /function isTrustedIpcSender/);
  assert.match(main, /function isSafeGitRef/);
  assert.doesNotMatch(main.replace(/ipcMain\.(?:handle|on)\(channel,/g, ''), /ipcMain\.(?:handle|on)\(/);
});
