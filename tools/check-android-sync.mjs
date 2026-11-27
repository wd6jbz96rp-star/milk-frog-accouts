#!/usr/bin/env node
/**
 * 每日记账 · Android 自动记账桥接自检（开发用，零依赖）
 *
 * 不依赖真机：注入一个与 MainActivity NativeBridge 同名的假桥，
 * 验证「开启自动记账 → 拉取通知 → 自动/待确认 → 确认 ack → 重新打开继续处理」。
 *
 * 用法：node tools/check-android-sync.mjs [url]
 */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const PORT = 9336;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
let passes = 0;

function check(name, ok, detail) {
  if (ok) {
    passes += 1;
    console.log('  ✔ ' + name);
  } else {
    failures += 1;
    console.log('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

async function waitForDevtools() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      if (res.ok) return;
    } catch (err) {
      /* wait */
    }
    await sleep(150);
  }
  throw new Error('Chrome DevTools 没有就绪');
}

function connect(wsUrl) {
  return new Promise((resolvePromise, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 0;
    const pending = new Map();
    const listeners = new Map();
    ws.addEventListener('open', () => {
      resolvePromise({
        send(method, params) {
          const id = (nextId += 1);
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params: params || {} }));
          });
        },
        on(method, fn) {
          if (!listeners.has(method)) listeners.set(method, []);
          listeners.get(method).push(fn);
        },
        close() {
          ws.close();
        },
      });
    });
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
        return;
      }
      (listeners.get(msg.method) || []).forEach((fn) => fn(msg.params));
    });
  });
}

async function newPage() {
  const res = await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent('about:blank'), {
    method: 'PUT',
  });
  if (!res.ok) throw new Error('创建页面失败：' + res.status);
  return res.json();
}

const firstCapture = {
  id: 'and-1',
  packageName: 'com.tencent.mm',
  appName: '微信',
  title: '微信支付',
  text: '微信支付凭证：向“美团”付款 25.80元，支付成功',
  postedAt: Date.now(),
  key: 'k1',
  channelId: 'pay',
  groupSummary: false,
};

const fakeBridge = `(() => {
  const key = '__dka_test_captures';
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([${JSON.stringify(firstCapture)}]));
  window.__captures = JSON.parse(localStorage.getItem(key) || '[]');
  window.__acked = [];
  window.__access = true;
  window.__captureEnabled = false;
  window.__captureAll = false;
  window.__keepAlive = false;
  window.__rebind = 0;
  window.__openedSettings = 0;
  window.__diag = { seen: 3, matched: 2, enqueued: 1, lastAt: Date.now(), lastReason: 'queued', connected: true };
  window.__notificationLog = [
    {
      id: 'log-1', packageName: 'com.tencent.mm', appName: '微信',
      title: '微信支付', text: '向“美团”付款 25.80元，支付成功',
      postedAt: Date.now(), reason: 'queued', matched: true, enqueued: true, captureEnabled: true
    },
    {
      id: 'log-2', packageName: 'com.example.chat', appName: '其他应用',
      title: '张三', text: '普通聊天消息', postedAt: Date.now() - 60000,
      reason: 'no_payment_word', matched: false, enqueued: false, captureEnabled: true
    }
  ];
  function save() { localStorage.setItem(key, JSON.stringify(window.__captures)); }
  window.AndroidBridge = {
    saveTextFile: () => true,
    setDarkMode: () => {},
    platform: () => 'android',
    notificationAccessEnabled: () => window.__access,
    openNotificationAccessSettings: () => { window.__openedSettings += 1; },
    setCaptureEnabled: (v) => {
      window.__captureEnabled = !!v;
      if (v) window.__keepAlive = true;
    },
    setCaptureAllApps: (v) => { window.__captureAll = !!v; },
    captureStatus: () => JSON.stringify({
      enabled: window.__captureEnabled,
      extended: window.__captureAll,
      count: window.__captures.length,
      dropped: 0,
      connected: window.__diag.connected,
      seen: window.__diag.seen,
      matched: window.__diag.matched,
      enqueued: window.__diag.enqueued,
      lastAt: window.__diag.lastAt,
      lastReason: window.__diag.lastReason,
      keepAliveRunning: window.__keepAlive,
      notificationPermission: true,
      lastCheckAt: Date.now(),
      lastRebindAt: Date.now()
    }),
    pullCaptures: () => JSON.stringify({ items: window.__captures, dropped: 0 }),
    ackCaptures: (raw) => {
      try {
        window.__acked = JSON.parse(raw || '[]');
        window.__captures = window.__captures.filter((c) => window.__acked.indexOf(c.id) === -1);
        save();
        return true;
      } catch (err) { return false; }
    },
    clearCaptures: () => { window.__captures = []; save(); },
    pullNotificationLog: () => JSON.stringify(window.__notificationLog),
    clearNotificationLog: () => { window.__notificationLog = []; },
    requestRebind: () => { window.__rebind += 1; },
    repairListener: () => { window.__rebind += 1; window.__diag.connected = true; window.__keepAlive = true; },
    forceRebind: () => { window.__rebind += 1; window.__diag.connected = true; window.__keepAlive = true; },
    startKeepAlive: () => { window.__keepAlive = true; },
    openAppSettings: () => { window.__openedSettings += 1; },
    openBatterySettings: () => { window.__openedSettings += 1; },
    resetDiagnostics: () => {
      window.__diag = { seen: 0, matched: 0, enqueued: 0, lastAt: 0, lastReason: '', connected: true };
      window.__keepAlive = true;
    },
    injectTestCapture: () => {
      if (!window.__captureEnabled) return false;
      const now = Date.now();
      window.__captures.push({
        id: 'test-inject', packageName: 'com.tencent.mm', appName: '微信',
        title: '微信支付', text: '微信支付凭证：向“美团”付款 25.80元，支付成功',
        postedAt: now, key: 'test-inject', channelId: 'dka-test', groupSummary: false
      });
      window.__diag.enqueued += 1;
      window.__diag.lastAt = now;
      window.__diag.lastReason = 'queued';
      save();
      return true;
    },
  };
})();`;

async function main() {
  const profile = resolve(tmpdir(), 'dka-android-sync-' + process.pid);
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-crash-reporter',
      '--disable-breakpad',
      '--no-first-run',
      '--remote-allow-origins=*',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await waitForDevtools();
    const target = await newPage();
    const page = await connect(target.webSocketDebuggerUrl);
    const logs = [];
    page.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') logs.push('console.error: ' + (p.args || []).map((a) => a.value || a.description || '').join(' '));
    });
    page.on('Runtime.exceptionThrown', (p) => logs.push('EXCEPTION: ' + (p.exceptionDetails && p.exceptionDetails.text)));
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: fakeBridge });

    async function evaluate(expression) {
      const res = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      return res.result.value;
    }

    const appUrl = url + (url.indexOf('?') === -1 ? '?' : '&') + 'no-dev=1';
    await page.send('Page.navigate', { url: appUrl + '#/list' });
    await sleep(900);
    await evaluate('localStorage.clear(); location.reload();');
    await sleep(1200);

    console.log('\n[1] 开启自动记账');
    check('Android 桥被识别', (await evaluate('DKA.store.getSettings().accounts.length')) >= 1);
    check('初始自动记账关闭', (await evaluate('DKA.store.getSettings().automation.enabled')) === false);
    // 自动记账 UI 已从设置页移除，测试直接开启后台状态
    await evaluate("DKA.store.updateAutomation({ enabled: true }); window.AndroidBridge.setCaptureEnabled(true); window.dispatchEvent(new Event('dka:resume')); 'ok'");
    await sleep(900);
    check('设置已开启', (await evaluate('DKA.store.getSettings().automation.enabled')) === true);
    check('原生捕获已启用', (await evaluate('window.__captureEnabled')) === true);
    check(
      '高置信度通知自动入账',
      (await evaluate("DKA.store.getEntries().some(e => e.amountCents === 2580 && e.source && e.source.captureId === 'and-1')")) === true
    );
    check('已确认 ack', (await evaluate('window.__acked.indexOf("and-1") !== -1')) === true);
    check('待确认为空', (await evaluate('DKA.store.getPending().length')) === 0);

    console.log('\n[1.1] 后续账单继续入账');
    await evaluate(`(() => {
      window.__captures.push({
        id: 'and-1b', packageName: 'com.tencent.mm', appName: '微信',
        title: '微信支付', text: '向“滴滴出行”付款 12.34元，支付成功',
        postedAt: Date.now(), key: 'k1b', channelId: 'pay', groupSummary: false
      });
      window.dispatchEvent(new Event('dka:resume'));
      return 'ok';
    })()`);
    await sleep(900);
    check(
      '第二笔通知也能自动入账',
      (await evaluate("DKA.store.getEntries().some(e => e.amountCents === 1234 && e.source && e.source.captureId === 'and-1b')")) === true
    );
    check('第二笔已 ack', (await evaluate('window.__acked.indexOf("and-1b") !== -1')) === true);

    console.log('\n[3] 重新打开应用后继续处理');
    await evaluate(`(() => {
      const second = {
        id: 'and-2', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '退款到账 25.80元', postedAt: Date.now(), key: 'k2', channelId: 'pay', groupSummary: false
      };
      localStorage.setItem('__dka_test_captures', JSON.stringify([second]));
      location.reload();
    })()`);
    await sleep(1500);
    check('重启后自动记账仍开启', (await evaluate('DKA.store.getSettings().automation.enabled')) === true);
    check('启动时拉取并生成待确认', (await evaluate('DKA.store.getPending().length')) === 1);
    check(
      '退款进入待确认而不是自动入账',
      (await evaluate('DKA.store.getPending()[0].parsed.refund')) === true
    );

    console.log('\n[4] 精简后的设置页');
    await evaluate("location.hash = '#/settings'; 'ok'");
    await sleep(400);
    check('设置页不再显示自动记账', (await evaluate("document.querySelectorAll('[data-act=toggle-automation], [data-act=parse-test], [data-act=open-notification-log]').length")) === 0);
    check('设置页不再显示预算', (await evaluate("document.querySelectorAll('[data-budget], .budget-details').length")) === 0);
    check('设置页不再显示关于', (await evaluate("(document.querySelector('.page') || {}).textContent.indexOf('关于') === -1")) === true);
    check('设置页保留微信账单入口', (await evaluate("!!document.querySelector('[data-act=import-wechat]')")) === true);

    const errors = logs.filter((line) => line.indexOf('EXCEPTION') !== -1 || line.indexOf('console.error') !== -1);
    check('页面无 JS 异常', errors.length === 0, errors.join(' | '));

    page.close();
    console.log('\n结果：' + passes + ' 通过，' + failures + ' 失败\n');
    process.exitCode = failures ? 1 : 0;
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
