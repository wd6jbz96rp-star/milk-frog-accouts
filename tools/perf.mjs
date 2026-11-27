#!/usr/bin/env node
/**
 * 奶娃记账 · 性能基准（开发用）
 * 用法：node tools/perf.mjs [条目数]
 * 前提：页面已通过 http://127.0.0.1:4173 提供，且本机有 Chrome。
 */
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9335;
const COUNT = Number(process.argv[2] || 8000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitDevtools() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch (err) {
      /* wait */
    }
    await sleep(150);
  }
  throw new Error('Chrome DevTools 未就绪');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 0;
    const pending = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params) {
          const id = (nextId += 1);
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params: params || {} }));
          });
        },
        close: () => ws.close(),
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
      }
    });
  });
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=/tmp/dka-perf-' + process.pid,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  try {
    await waitDevtools();
    const target = await (
      await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
    ).json();
    const page = await connect(target.webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__dkaReadyAt = 0;
        const obs = new MutationObserver(() => {
          if (!window.__dkaReadyAt && document.querySelector('.page-title')) {
            window.__dkaReadyAt = performance.now();
            obs.disconnect();
          }
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
      })();`,
    });
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:4173/#/list' });
    await sleep(1200);

    async function evaluate(expression) {
      const res = await page.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      return res.result.value;
    }

    const seeded = await evaluate(`(() => {
      const count = ${COUNT};
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const cats = ['food','transport','shopping','home','fun','medical','study','social','other'];
      const list = [];
      for (let i = 0; i < count; i += 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - (i % 36), 1 + (i % 27));
        const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
        const income = i % 17 === 0;
        const iso = new Date().toISOString();
        list.push({
          id: 'perf-' + i,
          type: income ? 'income' : 'expense',
          amountCents: 500 + (i % 400) * 13,
          categoryId: income ? 'salary' : cats[i % cats.length],
          date,
          note: (i % 3 ? '午饭' : '日常支出') + ' ' + i,
          createdAt: iso,
          updatedAt: iso
        });
      }
      DKA.store.addMany(list);
      const stored = JSON.parse(localStorage.getItem('dka.entries.v1') || '[]');
      return { seeded: stored.length, bytes: new Blob([localStorage.getItem('dka.entries.v1') || '']).size };
    })()`);
    console.log('数据:', seeded);

    await page.send('Page.reload');
    await sleep(1800);
    const startup = await evaluate(`({ rows: document.querySelectorAll('.entry-row').length, total: JSON.parse(localStorage.getItem('dka.entries.v1') || '[]').length })`);
    console.log('当前月行数:', startup.rows, '，总条目:', startup.total);

    const timings = await evaluate(`(async () => {
      const view = document.querySelector('#view');
      async function timeHash(hash) {
        const start = performance.now();
        await new Promise((resolve) => {
          const obs = new MutationObserver(() => { obs.disconnect(); requestAnimationFrame(() => resolve()); });
          obs.observe(view, { childList: true });
          location.hash = hash;
        });
        return performance.now() - start;
      }
      const samples = { list: [], stats: [], calendar: [] };
      for (let i = 0; i < 3; i += 1) {
        samples.stats.push(await timeHash('#/stats'));
        samples.list.push(await timeHash('#/list'));
        samples.calendar.push(await timeHash('#/calendar'));
      }
      await timeHash('#/list');
      const input = document.querySelector('#searchInput');
      const start = performance.now();
      await new Promise((resolve) => {
        const obs = new MutationObserver(() => { obs.disconnect(); requestAnimationFrame(() => resolve()); });
        obs.observe(view, { childList: true });
        input.value = '日常';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const searchTotal = performance.now() - start;
      return {
        list: samples.list,
        stats: samples.stats,
        calendar: samples.calendar,
        searchTotal,
        searchRender: Math.max(0, searchTotal - 140),
        rows: document.querySelectorAll('.entry-row').length
      };
    })()`);
    const med = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)];
    console.log('列表切换(中位数):', Math.round(med(timings.list)), 'ms');
    console.log('统计页切换(中位数):', Math.round(med(timings.stats)), 'ms');
    console.log('日历切换(中位数):', Math.round(med(timings.calendar)), 'ms');
    console.log('搜索总耗时(含140ms防抖):', Math.round(timings.searchTotal), 'ms，重绘约:', Math.round(timings.searchRender), 'ms，结果行数:', timings.rows);
    page.close();
    process.exitCode = 0;
  } finally {
    chrome.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('基准失败:', err && err.message ? err.message : err);
  process.exit(1);
});
