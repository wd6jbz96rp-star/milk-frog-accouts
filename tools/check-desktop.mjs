#!/usr/bin/env node
/**
 * 奶娃记账 · 桌面安装版自检（开发用）
 * 先运行安装版并开启调试端口：
 *   env -u ELECTRON_RUN_AS_NODE DKA_REMOTE_DEBUG=9555 \
 *     DKA_USER_DATA=./.build/mac-test-data \
 *     "dist/mac-arm64/奶娃记账.app/Contents/MacOS/奶娃记账" --no-sandbox
 * 再执行：node tools/check-desktop.mjs [port]
 *
 * 说明：--no-sandbox 只用于本机受限环境下的自检，正式安装版不需要该参数。
 */
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || 9555);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(name, ok, detail) {
  if (ok) console.log('  ✔ ' + name);
  else {
    failures += 1;
    console.log('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

async function connect() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find((item) => item.type === 'page');
  if (!page) throw new Error('没有找到应用页面');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    }
  });
  return {
    send(method, params) {
      const id = (nextId += 1);
      return new Promise((res, rej) => {
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params: params || {} }));
      });
    },
    close: () => ws.close(),
  };
}

async function evaluate(page, expression) {
  const res = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
  return res.result.value;
}

async function main() {
  const page = await connect();
  await page.send('Page.enable');
  await page.send('Runtime.enable');

  console.log('桌面安装版自检:');
  check('页面标题正确', String(await evaluate(page, 'document.title')).indexOf('奶娃记账') !== -1);
  check('原生桥已注入', (await evaluate(page, '!!(window.DesktopBridge && window.DesktopBridge.saveTextFile)')) === true);

  // 清空测试数据并验证记账持久化
  await evaluate(page, 'localStorage.clear(); location.reload(); "ok"');
  await sleep(1200);
  await evaluate(page, "location.hash = '#/add'");
  await sleep(500);
  await evaluate(
    page,
    "(() => { const el = document.querySelector('#amountInput'); el.value = '66.60'; document.querySelector('#noteInput').value = '桌面版自检'; document.querySelector('#entryForm').requestSubmit(); return 'ok'; })()"
  );
  await sleep(600);
  const rows = await evaluate(page, "document.querySelectorAll('.entry-row').length");
  check('桌面版可记账', rows === 1, 'rows=' + rows);

  await page.send('Page.reload');
  await sleep(1200);
  const persisted = await evaluate(page, "document.querySelectorAll('.entry-row').length");
  check('重启页面后数据仍在', persisted === 1, 'rows=' + persisted);

  await evaluate(page, "location.hash = '#/settings'");
  await sleep(500);
  const nativeText = await evaluate(page, "(document.querySelector('.about-text') || {}).textContent || ''");
  check('设置页显示安装版说明', nativeText.indexOf('安装版') !== -1, nativeText);
  check('未注册 Service Worker', (await evaluate(page, "navigator.serviceWorker.getRegistrations().then(list => list.length)")) === 0);

  await evaluate(page, "location.hash = '#/list'");
  await sleep(500);
  if (process.argv.includes('--demo')) {
    await evaluate(page, "DKA.store.clearEntries(); DKA.store.seedSample(); 'ok'");
    await page.send('Page.reload');
    await sleep(1200);
  }
  const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const out = resolve(ROOT, 'screenshots', 'desktop-app.png');
  await writeFile(out, Buffer.from(shot.data, 'base64'));
  console.log('  screenshot: screenshots/desktop-app.png');

  page.close();
  console.log(failures ? '\n结果：' + failures + ' 项失败' : '\n结果：全部通过');
  process.exitCode = failures ? 1 : 0;
}

main().catch((err) => {
  console.error('自检失败:', err && err.message ? err.message : err);
  process.exit(1);
});
