#!/usr/bin/env node
/**
 * 把根目录的 Web 应用资源同步到桌面端与 Android 工程。
 * 用法：node tools/sync-assets.mjs
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ITEMS = ['index.html', 'styles.css', 'manifest.webmanifest', 'icons', 'js'];
const TARGETS = [
  join(ROOT, 'desktop', 'www'),
  join(ROOT, 'tauri', 'web'),
  join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www'),
];

const only = process.argv[2] || '';
const targets = only === 'android' ? [TARGETS[2]] : TARGETS;

for (const target of targets) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const item of ITEMS) {
    await cp(join(ROOT, item), join(target, item), { recursive: true });
  }
  console.log('synced ->', target.replace(ROOT + '/', ''));
}
