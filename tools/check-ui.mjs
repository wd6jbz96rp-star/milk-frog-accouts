#!/usr/bin/env node
/**
 * 奶娃记账 · 浏览器自检脚本（开发用，零依赖）
 *
 * 通过 Chrome DevTools Protocol 打开页面、检查布局溢出、截取多尺寸截图。
 * 用法：node tools/check-ui.mjs [url] [输出目录]
 * 前提：本机安装了 Chrome，且页面可通过该 URL 访问（默认 http://127.0.0.1:4173/）。
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = process.argv[2] || 'http://127.0.0.1:4173/';

function appUrl(hash, demo) {
  const params = [];
  if (demo) params.push('demo=1');
  // no-dev 关闭实时刷新注入，便于验证生产模式下的 Service Worker
  params.push('no-dev=1');
  return url + (url.indexOf('?') === -1 ? '?' : '&') + params.join('&') + (hash || '');
}
const outDir = resolve(ROOT, process.argv[3] || 'screenshots');
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevtools() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      if (res.ok) return;
    } catch (err) {
      /* 等待启动 */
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

async function main() {
  await mkdir(outDir, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-crash-reporter',
      '--disable-breakpad',
      '--hide-scrollbars',
      '--no-first-run',
      '--remote-allow-origins=*',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=/tmp/dka-check-ui-' + process.pid,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await waitForDevtools();
    const target = await newPage();
    const page = await connect(target.webSocketDebuggerUrl);
    const logs = [];
    page.on('Runtime.consoleAPICalled', (p) => logs.push('console.' + p.type + ': ' + (p.args || []).map((a) => a.value || a.description || '').join(' ')));
    page.on('Runtime.exceptionThrown', (p) => logs.push('EXCEPTION: ' + (p.exceptionDetails && p.exceptionDetails.text)));
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.navigate', { url: appUrl('#/list', true) });
    await sleep(1400);

    const viewport = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
    await page.send('Emulation.setDeviceMetricsOverride', viewport);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await page.send('Page.navigate', { url: appUrl('#/list', true) });
    await sleep(1400);

    async function evaluate(expression) {
      const res = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      return res.result.value;
    }

    async function shot(name) {
      const res = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(resolve(outDir, name + '.png'), Buffer.from(res.data, 'base64'));
      console.log('  screenshot:', name + '.png');
    }

    async function gotoHash(hash) {
      await evaluate('location.hash = ' + JSON.stringify(hash));
      await sleep(500);
    }

    const metrics = await evaluate(`(() => ({
      innerWidth: window.innerWidth,
      htmlScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      entries: document.querySelectorAll('.entry-row').length,
      navLinks: document.querySelectorAll('[data-nav]').length,
      summaryCards: document.querySelectorAll('.summary-grid .stat').length,
      activeNav: (document.querySelector('[data-nav].active') || {}).getAttribute && document.querySelector('[data-nav].active').getAttribute('data-nav'),
      title: document.title
    }))()`);
    console.log('移动端指标:', metrics);
    const parttimeIcon = await evaluate(
      "(() => { const s = window.DKA.store.getSettings(); const c = s.categories.find(x => x.id === 'parttime'); return c ? c.icon : null; })()"
    );
    console.log('组合 emoji 图标:', JSON.stringify(parttimeIcon), parttimeIcon === '🧑‍💻' ? '✔' : '✘ 被截断');
    if (parttimeIcon !== '🧑‍💻') process.exitCode = 1;
    await shot('mobile-list');

    await gotoHash('#/add');
    await shot('mobile-add');
    await evaluate("document.querySelector('[data-act=\"form-type\"][data-type=\"income\"]').click(); 'ok'");
    await sleep(500);
    await shot('mobile-add-income');

    await gotoHash('#/calendar');
    await shot('mobile-calendar');

    await gotoHash('#/stats');
    await shot('mobile-stats');
    const statsMetrics = await evaluate(`(() => ({
      donut: document.querySelectorAll('.donut circle').length,
      netLines: document.querySelectorAll('.net-line-chart .net-line').length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }))()`);
    console.log('统计页:', statsMetrics);

    await evaluate("document.querySelector('[data-act=\"stats-mode\"][data-mode=\"year\"]').click(); 'ok'");
    await sleep(500);
    await shot('mobile-stats-year');
    const yearStatsMetrics = await evaluate(`(() => ({
      months: document.querySelectorAll('.net-rank-row').length,
      categories: document.querySelectorAll('.rank-row').length,
      mode: (document.querySelector('[data-act="stats-mode"].active') || {}).textContent,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }))()`);
    console.log('统计年模式:', yearStatsMetrics);
    await evaluate("document.querySelector('[data-act=\"stats-mode\"][data-mode=\"month\"]').click(); 'ok'");
    await sleep(300);

    await gotoHash('#/settings');
    await shot('mobile-settings');
    const settingsMetrics = await evaluate(`(() => ({
      budgetInputs: document.querySelectorAll('[data-budget]').length,
      categories: document.querySelectorAll('.cat-manage-row').length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }))()`);
    console.log('设置页:', settingsMetrics);

    // 待确认页（注入一条通知识别结果，验证审核卡片布局）
    await evaluate(`(() => {
      const date = DKA.core.todayStr();
      DKA.store.addPending({
        captureId: 'ui-p1', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '向“美团”付款 25.80元，支付成功', postedAt: Date.now(),
        parsed: { type: 'expense', amountCents: 2580, merchant: '美团', date, accountId: 'wechat', categoryId: 'food', confidence: 0.95, transfer: false, refund: false, warnings: [], dedupeKey: 'ui-p1' }
      });
      DKA.store.addPending({
        captureId: 'ui-p2', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '退款到账 12.00元', postedAt: Date.now(),
        parsed: { type: 'income', amountCents: 1200, merchant: '美团', date, accountId: 'wechat', categoryId: 'other-income', confidence: 0.5, transfer: false, refund: true, warnings: ['退款'], dedupeKey: 'ui-p2' }
      });
      location.hash = '#/review';
    })()`);
    await sleep(600);
    await shot('mobile-review');
    const reviewMetrics = await evaluate(`(() => ({
      cards: document.querySelectorAll('.review-card').length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      badge: (document.querySelector('[data-pending-badge]:not([hidden])') || {}).textContent
    }))()`);
    console.log('待确认页:', reviewMetrics);

    // ---------------- T-008 多风格 UI 主题 ----------------
    console.log('\n界面风格检查:');
    const uiStyleIds = ['cartoon-journal', 'natural-organic', 'macos-vibrancy', 'zen-garden', 'hand-drawn-doodle'];
    await gotoHash('#/settings');
    const styleInfo = await evaluate(`(() => {
      const options = Array.from(document.querySelectorAll('[data-act="set-ui-style"]'));
      return {
        ids: options.map((el) => el.getAttribute('data-style')),
        htmlStyle: document.documentElement.getAttribute('data-style'),
        stored: window.DKA.store.getSettings().uiStyle,
        active: (document.querySelector('.style-option.active') || {}).getAttribute
          ? document.querySelector('.style-option.active').getAttribute('data-style')
          : null,
        previews: Array.from(document.querySelectorAll('.style-preview')).map((el) => el.getAttribute('data-preview')),
        swatches: document.querySelectorAll('.style-swatches i').length,
        checks: document.querySelectorAll('.style-check').length
      };
    })()`);
    console.log('  选项:', styleInfo.ids.join(', '));
    if (styleInfo.ids.length !== 5 || JSON.stringify(styleInfo.ids) !== JSON.stringify(uiStyleIds)) {
      console.log('  ✘ 风格选项不是 5 套');
      process.exitCode = 1;
    } else {
      console.log('  ✔ 5 套风格选项');
    }
    if (styleInfo.htmlStyle !== 'cartoon-journal' || styleInfo.stored !== 'cartoon-journal' || styleInfo.active !== 'cartoon-journal') {
      console.log('  ✘ 默认风格不是 cartoon-journal', styleInfo);
      process.exitCode = 1;
    } else {
      console.log('  ✔ 默认 cartoon-journal（html / settings / 选中态）');
    }
    if (styleInfo.swatches < 15 || styleInfo.checks !== 5 || styleInfo.previews.length !== 5) {
      console.log('  ✘ 风格预览元素缺失', styleInfo);
      process.exitCode = 1;
    }

    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 1240, deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    await evaluate(
      "(() => { const el = document.querySelector('.ui-style-section'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76); return 'ok'; })()"
    );
    await sleep(300);
    await shot('mobile-style-picker');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(300);

    async function stylePageCheck(label) {
      const pages = [
        ['#/list', '明细'],
        ['#/calendar', '日历'],
        ['#/stats', '统计'],
        ['#/settings', '设置'],
        ['#/review', '待确认'],
      ];
      const bad = [];
      const rows = [];
      for (const [hash, name] of pages) {
        await evaluate('location.hash = ' + JSON.stringify(hash));
        await sleep(260);
        const m = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
        rows.push(name + ' ' + m.scroll + '/' + m.inner);
        if (m.scroll > m.inner) bad.push(name);
      }
      console.log('  ' + label + '：' + rows.join('，') + (bad.length ? ' ✘ 横向溢出' : ' ✔'));
      if (bad.length) process.exitCode = 1;
      return bad;
    }

    for (const style of uiStyleIds) {
      // 浅色
      await gotoHash('#/settings');
      await evaluate("document.querySelector('[data-act=\"set-ui-style\"][data-style=\"" + style + "\"]').click(); 'ok'");
      await sleep(260);
      await evaluate("document.querySelector('[data-act=\"set-theme\"][data-theme=\"light\"]').click(); 'ok'");
      await sleep(260);
      const switched = await evaluate(`(() => ({
        htmlStyle: document.documentElement.getAttribute('data-style'),
        theme: document.documentElement.getAttribute('data-theme'),
        stored: window.DKA.store.getSettings().uiStyle,
        active: (document.querySelector('.style-option.active') || {}).getAttribute
          ? document.querySelector('.style-option.active').getAttribute('data-style')
          : null
      }))()`);
      if (switched.htmlStyle !== style || switched.stored !== style || switched.active !== style || switched.theme !== 'light') {
        console.log('  ✘ 切换到 ' + style + ' 失败', switched);
        process.exitCode = 1;
      } else {
        console.log('  ✔ ' + style + ' 切换即时生效并写入 settings');
      }
      await gotoHash('#/list');
      await evaluate("document.querySelector('[data-act=\"list-view\"][data-view=\"month\"]').click(); 'ok'");
      await sleep(320);
      await shot('style-' + style);
      await stylePageCheck(style + ' 浅色 390px');

      // 深色
      await gotoHash('#/settings');
      await evaluate("document.querySelector('[data-act=\"set-theme\"][data-theme=\"dark\"]').click(); 'ok'");
      await sleep(260);
      await gotoHash('#/list');
      await evaluate("document.querySelector('[data-act=\"list-view\"][data-view=\"month\"]').click(); 'ok'");
      await sleep(320);
      await shot('style-' + style + '-dark');
      await stylePageCheck(style + ' 深色 390px');

      // 跟随系统 + 系统深色（验证 auto 分支的暗色 token）
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
      await gotoHash('#/settings');
      await evaluate("document.querySelector('[data-act=\"set-theme\"][data-theme=\"auto\"]').click(); 'ok'");
      await sleep(260);
      await gotoHash('#/list');
      await evaluate("document.querySelector('[data-act=\"list-view\"][data-view=\"month\"]').click(); 'ok'");
      await sleep(300);
      const autoDark = await evaluate(`(() => {
        const bg = (getComputedStyle(document.body).backgroundColor.match(/\\d+/g) || []).map(Number);
        return {
          theme: document.documentElement.getAttribute('data-theme'),
          style: document.documentElement.getAttribute('data-style'),
          bg: bg,
          scroll: document.documentElement.scrollWidth,
          inner: window.innerWidth
        };
      })()`);
      const autoDarkOk =
        autoDark.theme === 'auto' &&
        autoDark.style === style &&
        autoDark.bg.length >= 3 &&
        autoDark.bg[0] < 90 &&
        autoDark.bg[1] < 90 &&
        autoDark.bg[2] < 90 &&
        autoDark.scroll <= autoDark.inner;
      console.log(
        '  ' + (autoDarkOk ? '✔' : '✘') + ' ' + style + ' auto + 系统深色（bg ' + autoDark.bg.join(',') + '）'
      );
      if (!autoDarkOk) process.exitCode = 1;
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });

      // 320px 窄屏（浅色）抽查
      await page.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 2, mobile: true });
      await gotoHash('#/settings');
      await evaluate("document.querySelector('[data-act=\"set-theme\"][data-theme=\"light\"]').click(); 'ok'");
      await sleep(260);
      await gotoHash('#/list');
      await evaluate("document.querySelector('[data-act=\"list-view\"][data-view=\"month\"]').click(); 'ok'");
      await sleep(300);
      await stylePageCheck(style + ' 浅色 320px');
      await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }

    // 刷新后保持
    await gotoHash('#/settings');
    await evaluate("document.querySelector('[data-act=\"set-ui-style\"][data-style=\"zen-garden\"]').click(); 'ok'");
    await sleep(300);
    await page.send('Page.reload');
    await sleep(1100);
    const styleAfterReload = await evaluate(`(() => ({
      htmlStyle: document.documentElement.getAttribute('data-style'),
      stored: window.DKA.store.getSettings().uiStyle,
      loaded: !!window.DKA.store
    }))()`);
    if (styleAfterReload.htmlStyle === 'zen-garden' && styleAfterReload.stored === 'zen-garden') {
      console.log('  ✔ 刷新后保持 zen-garden');
    } else {
      console.log('  ✘ 刷新后未保持风格', styleAfterReload);
      process.exitCode = 1;
    }

    // 恢复默认：卡通 + 跟随系统
    await gotoHash('#/settings');
    await evaluate("document.querySelector('[data-act=\"set-ui-style\"][data-style=\"cartoon-journal\"]').click(); 'ok'");
    await sleep(260);
    await evaluate("document.querySelector('[data-act=\"set-theme\"][data-theme=\"auto\"]').click(); 'ok'");
    await sleep(260);
    const restored = await evaluate("({ style: document.documentElement.getAttribute('data-style'), theme: document.documentElement.getAttribute('data-theme') })");
    if (restored.style !== 'cartoon-journal' || restored.theme !== 'auto') {
      console.log('  ✘ 未能恢复默认风格/主题', restored);
      process.exitCode = 1;
    } else {
      console.log('  ✔ 已恢复默认 cartoon-journal / auto');
    }

    // 桌面尺寸
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await evaluate("location.hash = '#/list'");
    await sleep(600);
    const desktop = await evaluate(`(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      sidebarDisplay: getComputedStyle(document.querySelector('.sidebar')).display,
      tabbarDisplay: getComputedStyle(document.querySelector('.tabbar')).display
    }))()`);
    console.log('桌面端指标:', desktop);
    await shot('desktop-list-dark');

    console.log('响应式宽度检查:');
    const widths = [320, 360, 375, 414, 768, 940, 1024, 1280];
    for (const width of widths) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 768,
      });
      await evaluate("location.hash = '#/list'");
      await sleep(320);
      const list = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      await evaluate("location.hash = '#/stats'");
      await sleep(320);
      const stats = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      await evaluate("location.hash = '#/review'");
      await sleep(320);
      const review = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      await evaluate("location.hash = '#/calendar'");
      await sleep(320);
      const calendar = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      await evaluate("location.hash = '#/settings'");
      await sleep(320);
      const settings = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      await evaluate("location.hash = '#/add'");
      await sleep(320);
      const add = await evaluate('({ inner: window.innerWidth, scroll: document.documentElement.scrollWidth })');
      const ok =
        list.scroll <= list.inner &&
        stats.scroll <= stats.inner &&
        review.scroll <= review.inner &&
        calendar.scroll <= calendar.inner &&
        settings.scroll <= settings.inner &&
        add.scroll <= add.inner;
      console.log(
        '  ' + width + 'px: 明细 ' + list.scroll + '/' + list.inner + '，统计 ' + stats.scroll + '/' + stats.inner + '，待确认 ' + review.scroll + '/' + review.inner + '，日历 ' + calendar.scroll + '/' + calendar.inner + '，设置 ' + settings.scroll + '/' + settings.inner + '，记账 ' + add.scroll + '/' + add.inner + (ok ? ' ✔' : ' ✘ 横向溢出')
      );
      if (!ok) process.exitCode = 1;
    }

    console.log('离线 / Service Worker 检查:');
    await page.send('Network.enable');
    const swState = await evaluate(
      "Promise.race([navigator.serviceWorker.ready.then(r => r.active ? 'active' : 'none'), new Promise(r => setTimeout(() => r('timeout'), 4000))])"
    );
    const cacheKeys = await evaluate('caches.keys().then(keys => keys.join(","))');
    console.log('  Service Worker:', swState, '缓存:', cacheKeys || '(空)');
    if (swState !== 'active') process.exitCode = 1;

    await page.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await page.send('Page.reload');
    await sleep(1600);
    const offlineTitle = await evaluate("(document.querySelector('.page-title') || {}).textContent || ''");
    const offlineEntries = await evaluate("document.querySelectorAll('.entry-row').length");
    console.log('  断网刷新:', JSON.stringify(offlineTitle), '账目数', offlineEntries, offlineTitle ? '✔' : '✘');
    if (!offlineTitle) process.exitCode = 1;
    await page.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    const errors = logs.filter((line) => line.indexOf('EXCEPTION') !== -1 || line.indexOf('console.error') !== -1);
    console.log(errors.length ? '页面错误:\n' + errors.join('\n') : '页面无 JS 异常');
    page.close();
    process.exitCode = errors.length ? 1 : 0;
  } finally {
    chrome.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
