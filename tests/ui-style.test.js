'use strict';

/**
 * T-008 多风格 UI 主题：设置默认值、sanitize 迁移与持久化。
 * 在 Node 中模拟 localStorage，直接加载浏览器端的 store.js。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const memory = new Map();
globalThis.localStorage = {
  getItem(key) {
    return memory.has(key) ? memory.get(key) : null;
  },
  setItem(key, value) {
    memory.set(key, String(value));
  },
  removeItem(key) {
    memory.delete(key);
  },
  clear() {
    memory.clear();
  },
};

globalThis.DKA = {};
globalThis.DKA.core = require('../js/core.js');
globalThis.DKA.automation = require('../js/automation.js');
require('../js/categories.js');
require('../js/store.js');
const store = globalThis.DKA.store;

const EXPECTED = [
  'cartoon-journal',
  'natural-organic',
  'macos-vibrancy',
  'zen-garden',
  'hand-drawn-doodle',
];

function readSettings() {
  return JSON.parse(localStorage.getItem('dka.settings.v1'));
}

test('内置 5 套界面风格，默认轻卡通手账', () => {
  assert.deepEqual(
    store.uiStyles.map((s) => s.id),
    EXPECTED
  );
  assert.deepEqual(store.uiStyleIds, EXPECTED);
  assert.equal(store.defaultUiStyle, 'cartoon-journal');
  store.uiStyles.forEach((s) => {
    assert.equal(typeof s.label, 'string');
    assert.ok(s.label.length > 1, s.id + ' 需要名称');
    assert.equal(typeof s.note, 'string');
    assert.equal(s.swatches.length, 3, s.id + ' 需要 3 个色板');
  });
  assert.equal(store.sanitizeSettings({}).uiStyle, 'cartoon-journal');
});

test('旧设置没有 uiStyle 时自动补默认，且不覆盖主题', () => {
  const migrated = store.sanitizeSettings({ theme: 'dark', statsMode: 'year' });
  assert.equal(migrated.uiStyle, 'cartoon-journal');
  assert.equal(migrated.theme, 'dark');
  assert.equal(migrated.statsMode, 'year');
});

test('未知 / 非法 uiStyle 回退默认', () => {
  ['', 'purple', null, 42, {}, [], 'CARTOON-JOURNAL'].forEach((value) => {
    assert.equal(store.sanitizeSettings({ uiStyle: value }).uiStyle, 'cartoon-journal');
  });
});

test('合法的 uiStyle 会被保留', () => {
  EXPECTED.forEach((id) => {
    assert.equal(store.sanitizeSettings({ uiStyle: id }).uiStyle, id);
  });
});

test('setUiStyle 持久化，刷新（重新 sanitize）后保持', async () => {
  localStorage.clear();
  await store.init();
  assert.equal(store.getSettings().uiStyle, 'cartoon-journal');

  store.setUiStyle('zen-garden');
  assert.equal(store.getSettings().uiStyle, 'zen-garden');
  assert.equal(readSettings().uiStyle, 'zen-garden');

  // 模拟刷新：从 localStorage 读回并 sanitize
  const reloaded = store.sanitizeSettings(readSettings());
  assert.equal(reloaded.uiStyle, 'zen-garden');
});

test('setUiStyle 拒绝未知风格，不破坏当前设置', async () => {
  localStorage.clear();
  await store.init();
  store.setUiStyle('natural-organic');
  store.setUiStyle('not-a-style');
  assert.equal(store.getSettings().uiStyle, 'natural-organic');
});

test('风格与浅色/深色主题相互独立', async () => {
  localStorage.clear();
  await store.init();
  store.setUiStyle('macos-vibrancy');
  store.setTheme('dark');
  assert.equal(store.getSettings().uiStyle, 'macos-vibrancy');
  assert.equal(store.getSettings().theme, 'dark');
  store.setUiStyle('hand-drawn-doodle');
  assert.equal(store.getSettings().theme, 'dark');
  assert.equal(store.getSettings().uiStyle, 'hand-drawn-doodle');
});
