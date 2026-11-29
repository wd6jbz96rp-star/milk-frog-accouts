#!/usr/bin/env node
/**
 * 奶娃记账 · 交互流程自检（开发用，零依赖）
 *
 * 通过 Chrome DevTools Protocol 模拟真实操作：记账、编辑、筛选、删除撤销、
 * 日历、统计、预算、分类管理与迁移、JSON/CSV 导入导出、清空。
 *
 * 用法：node tools/check-flows.mjs [url]
 * 前提：本机安装 Chrome，且页面可通过该 URL 访问（默认 http://127.0.0.1:4173/）。
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const PORT = 9334;
const fixturesDir = resolve(tmpdir(), 'dka-check-flows-' + process.pid);
const downloadDir = resolve(fixturesDir, 'downloads');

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
  await mkdir(downloadDir, { recursive: true });

  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const todayStr = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
  const fixtureJson = {
    app: 'dka',
    version: 1,
    entries: [
      {
        id: 'fixture-1',
        type: 'expense',
        amountCents: 1234,
        categoryId: 'food',
        date: todayStr,
        note: '备份导入',
        createdAt: today.toISOString(),
        updatedAt: today.toISOString(),
      },
      { id: 'bad', type: 'expense', amountCents: 0, date: todayStr },
    ],
  };
  const fixtureMerge = resolve(fixturesDir, 'import.json');
  await writeFile(fixtureMerge, JSON.stringify(fixtureJson, null, 2));

  const replaceJson = {
    app: 'dka',
    version: 1,
    entries: [
      {
        id: 'replace-1',
        type: 'income',
        amountCents: 5000,
        categoryId: 'salary',
        date: todayStr,
        note: '覆盖导入',
        createdAt: today.toISOString(),
        updatedAt: today.toISOString(),
      },
    ],
  };
  const fixtureReplace = resolve(fixturesDir, 'replace.json');
  await writeFile(fixtureReplace, JSON.stringify(replaceJson, null, 2));

  const fixtureCsv = resolve(fixturesDir, 'import.csv');
  await writeFile(
    fixtureCsv,
    '\uFEFF日期,类型,分类,金额,备注\r\n' +
      todayStr +
      ',支出,餐饮,12.50,CSV 导入\r\n' +
      todayStr +
      ',收入,未知分类,100,测试未知分类\r\n'
  );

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
      '--user-data-dir=/tmp/dka-check-flows-' + process.pid,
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
      if (p.type === 'error' || p.type === 'warning') logs.push(p.type + ': ' + (p.args || []).map((a) => a.value || a.description || '').join(' '));
    });
    page.on('Runtime.exceptionThrown', (p) => logs.push('EXCEPTION: ' + (p.exceptionDetails && p.exceptionDetails.text)));

    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('DOM.enable');
    await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await page.send('Page.navigate', { url: url + '#/list' });
    await sleep(1100);

    async function evaluate(expression) {
      const res = await page.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (res.exceptionDetails) {
        throw new Error('JS 异常: ' + res.exceptionDetails.text + ' @ ' + (res.exceptionDetails.exception || {}).description);
      }
      return res.result.value;
    }

    async function wait(ms) {
      await sleep(ms || 350);
    }

    async function click(selector) {
      const result = await evaluate(
        '(() => { const el = document.querySelector(' +
          JSON.stringify(selector) +
          '); if (!el) return "NOT_FOUND"; el.click(); return "ok"; })()'
      );
      if (result !== 'ok') throw new Error('找不到元素: ' + selector);
      await wait();
    }

    async function setValue(selector, value) {
      const result = await evaluate(
        '(() => { const el = document.querySelector(' +
          JSON.stringify(selector) +
          '); if (!el) return "NOT_FOUND"; el.value = ' +
          JSON.stringify(value) +
          '; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return "ok"; })()'
      );
      if (result !== 'ok') throw new Error('找不到输入框: ' + selector);
      await wait(320);
    }

    async function submit(selector) {
      const result = await evaluate(
        '(() => { const el = document.querySelector(' +
          JSON.stringify(selector) +
          '); if (!el) return "NOT_FOUND"; el.requestSubmit(); return "ok"; })()'
      );
      if (result !== 'ok') throw new Error('找不到表单: ' + selector);
      await wait(450);
    }

    async function setFile(selector, path) {
      const doc = await page.send('DOM.getDocument', { depth: -1 });
      const found = await page.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
      if (!found.nodeId) throw new Error('找不到文件输入框: ' + selector);
      await page.send('DOM.setFileInputFiles', { files: [path], nodeId: found.nodeId });
      await wait(700);
    }

    const readEntries = () =>
      evaluate('JSON.parse(localStorage.getItem("dka.entries.v1") || "[]")');
    const readSettings = () =>
      evaluate('JSON.parse(localStorage.getItem("dka.settings.v1") || "null")');

    console.log('\n[1] 初始状态');
    await evaluate('localStorage.clear(); "ok"');
    await page.send('Page.reload', { ignoreCache: true });
    await sleep(1100);
    check('首次进入显示空状态', (await evaluate("document.querySelector('.empty-title') && document.querySelector('.empty-title').textContent")) === '这一天还没有账目');
    check('xlsx 解析库与微信导入模块已加载', (await evaluate("typeof XLSX !== 'undefined' && !!(DKA && DKA.wechatImport)")) === true);
    const parsedXlsx = await evaluate(
      "fetch('./tests/fixtures/wechat-import-sample.xlsx').then(r => r.arrayBuffer()).then(buf => { const out = DKA.wechatImport.parseWorkbook(new Uint8Array(buf), { settings: DKA.store.getSettings(), accountId: 'wechat' }); return { ok: out.ok, count: out.items.length, special: out.skippedBy.special, first: out.items[0] && out.items[0].amountCents }; })"
    );
    check('浏览器内能解析微信 xlsx', parsedXlsx && parsedXlsx.ok === true && parsedXlsx.count === 2 && parsedXlsx.special === 1, JSON.stringify(parsedXlsx));

    console.log('\n[2] 新增一笔支出');
    check('无账目页使用空状态记一笔', (await evaluate("!!document.querySelector('[data-act=add-for-day]')")) === true);
    check('无账目页没有底部加号按钮', (await evaluate("document.querySelectorAll('.list-add').length")) === 0);
    check('右侧悬浮加号已移除', (await evaluate("document.querySelectorAll('#fabAdd, .fab').length")) === 0);
    check('底部导航不再有记账 Tab', (await evaluate("document.querySelectorAll('.tabbar [data-nav=add]').length")) === 0);
    await click('[data-act="add-for-day"]');
    check('进入记账页', (await evaluate('location.hash')) === '#/add');
    await setValue('#amountInput', '25.50');
    await click('#catGrid .cat[data-cat="transport"]');
    await setValue('#noteInput', '打车');
    await submit('#entryForm');
    check('保存后回到明细', (await evaluate('location.hash')) === '#/list');
    check('明细出现 1 笔', (await evaluate("document.querySelectorAll('.entry-row').length")) === 1);
    check('有账目页最底层出现加号按钮', (await evaluate("!!document.querySelector('.list-add') && document.querySelector('.list-add').textContent.includes('记一笔')")) === true);
    await click('.list-add');
    check('底部加号能打开记账页', (await evaluate('location.hash')) === '#/add');
    await evaluate("location.hash = '#/list'; 'ok'");
    await wait(500);
    check('支出合计 ¥25.50', (await evaluate("document.querySelector('.stat-value.expense').textContent")) === '¥25.50');
    let entries = await readEntries();
    check('金额以整数分存储', entries[0] && entries[0].amountCents === 2550, JSON.stringify(entries[0] && entries[0].amountCents));
    check('分类与备注保存正确', entries[0] && entries[0].categoryId === 'transport' && entries[0].note === '打车');
    check('交易时间保存为 HH:mm', /^\d{2}:\d{2}$/.test(entries[0] && entries[0].time));
    check(
      '明细行显示交易时间',
      (await evaluate("(document.querySelector('.entry-note') || {}).textContent || ''")).match(/^\d{2}:\d{2}/) !== null
    );

    console.log('\n[3] 刷新后数据持久化');
    await page.send('Page.reload');
    await sleep(900);
    check('刷新后仍有 1 笔', (await evaluate("document.querySelectorAll('.entry-row').length")) === 1);

    console.log('\n[3.1] 每天 / 每月视图');
    check(
      '默认每天视图',
      (await evaluate("(document.querySelector('[data-act=\"list-view\"].active') || {}).textContent")) === '每天'
    );
    const yesterdayStr = await evaluate(
      "(() => { const d = new Date(); d.setDate(d.getDate() - 1); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()"
    );
    check('明细不再有左侧日期输入框', (await evaluate("document.querySelectorAll('#listDateInput').length")) === 0);
    check('明细保留纯文字日期按钮', (await evaluate("!!document.querySelector('[data-act=open-day-picker]')")) === true);
    await click('[data-act="open-day-picker"]');
    check('点击日期打开应用内月历', (await evaluate("!!document.querySelector('.day-picker-modal')")) === true);
    await click('[data-act="picker-select-date"][data-date="' + yesterdayStr + '"]');
    check('月历选择日期生效', (await evaluate("(document.querySelector('.day-date-main') || {}).textContent")) === yesterdayStr.replace(/-/g, '/'));
    check('前一天没有账目', (await evaluate("document.querySelectorAll('.entry-row').length")) === 0);
    check('前一天无账目时不显示底部加号', (await evaluate("document.querySelectorAll('.list-add').length")) === 0);
    await click('[data-act="day-next"]');
    check('回到今天', (await evaluate("(document.querySelector('.day-date-main') || {}).textContent")) === todayStr.replace(/-/g, '/'));
    const beforeSwipe = await evaluate("(document.querySelector('.day-date-main') || {}).textContent");
    await evaluate(`(() => {
      const el = document.querySelector('.day-date-btn');
      const opts = (x, type) => new PointerEvent(type, { bubbles: true, clientX: x, clientY: 120, pointerId: 7, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0 });
      el.dispatchEvent(opts(300, 'pointerdown'));
      el.dispatchEvent(opts(90, 'pointerup'));
      return 'ok';
    })()`);
    await wait(250);
    const afterSwipe = await evaluate("(document.querySelector('.day-date-main') || {}).textContent");
    check('左滑切换到后一天', afterSwipe !== beforeSwipe, beforeSwipe + ' -> ' + afterSwipe);
    await evaluate(`(() => {
      const el = document.querySelector('.day-date-btn');
      const opts = (x, type) => new PointerEvent(type, { bubbles: true, clientX: x, clientY: 120, pointerId: 8, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0 });
      el.dispatchEvent(opts(90, 'pointerdown'));
      el.dispatchEvent(opts(300, 'pointerup'));
      return 'ok';
    })()`);
    await wait(250);
    check('右滑切回前一天', (await evaluate("(document.querySelector('.day-date-main') || {}).textContent")) === beforeSwipe);
    check('日期组件有左箭头', (await evaluate("!!document.querySelector('[data-act=day-prev]')")) === true);
    await click('[data-act="day-prev"]');
    check('左箭头切到前一天', (await evaluate("(document.querySelector('.day-date-main') || {}).textContent")) !== beforeSwipe);
    await click('[data-act="day-next"]');
    check('右箭头切回今天', (await evaluate("(document.querySelector('.day-date-main') || {}).textContent")) === beforeSwipe);
    check('今天账目恢复', (await evaluate("document.querySelectorAll('.entry-row').length")) === 1);
    check('今天恢复底部加号', (await evaluate("document.querySelectorAll('.list-add').length")) === 1);
    await click('[data-act="list-view"][data-view="month"]');
    check(
      '切换到每月视图',
      (await evaluate("document.querySelector('.month-label') ? 1 : 0")) === 1 &&
        (await evaluate("document.querySelectorAll('[data-act=\"filter-type\"]').length")) === 3
    );
    check('月视图筛选默认折叠', (await evaluate("!!document.querySelector('.filter-details') && !document.querySelector('.filter-details').open")) === true);
    check('月视图有账目时也显示底部加号', (await evaluate("document.querySelectorAll('.list-add').length")) === 1);

    console.log('\n[4] 筛选与搜索');
    await click('[data-act="filter-type"][data-type="expense"]');
    check('筛选后筛选区自动展开', (await evaluate("document.querySelector('.filter-details').open")) === true);
    check('筛选结果提示出现', (await evaluate("document.querySelector('.filter-note') && document.querySelector('.filter-note').textContent")) === '筛选结果 1 笔');
    await setValue('#searchInput', 'zzz');
    check('搜索无结果时显示空状态', (await evaluate("document.querySelector('.empty-title') && document.querySelector('.empty-title').textContent")) === '没有符合条件的账目');
    await click('[data-act="clear-filters"]');
    check('清除筛选恢复 1 笔', (await evaluate("document.querySelectorAll('.entry-row').length")) === 1);

    console.log('\n[5] 编辑账目');
    await click('.entry-hit');
    check('进入编辑页', (await evaluate('location.hash')) === '#/add');
    check('金额回填正确', (await evaluate("document.querySelector('#amountInput').value")) === '25.50');
    check('时间回填正确', /^\d{2}:\d{2}$/.test(await evaluate("document.querySelector('#timeInput').value")));
    await setValue('#amountInput', '30.00');
    await submit('#entryForm');
    check('编辑后合计更新', (await evaluate("document.querySelector('.stat-value.expense').textContent")) === '¥30.00');
    entries = await readEntries();
    check('编辑后仍只有 1 笔', entries.length === 1 && entries[0].amountCents === 3000);

    console.log('\n[6] 删除与撤销');
    await click('.entry-del');
    check('删除后列表为空', (await evaluate("document.querySelectorAll('.entry-row').length")) === 0);
    check('出现撤销提示', (await evaluate("document.querySelector('.toast-action') && document.querySelector('.toast-action').textContent")) === '撤销');
    await click('.toast-action');
    check('撤销后恢复 1 笔', (await evaluate("document.querySelectorAll('.entry-row').length")) === 1);

    console.log('\n[7] 日历');
    await click('.tabbar a[href="#/calendar"]');
    const cellCount = await evaluate("document.querySelectorAll('.cal-cell:not(.cal-blank)').length");
    check('日历天数正确', cellCount === 30 || cellCount === 31 || cellCount === 28 || cellCount === 29, String(cellCount));
    const blankCellStyle = await evaluate(
      "(() => { const c = document.querySelector('.cal-cell.cal-blank'); if (!c) return null; const s = getComputedStyle(c); return { border: s.borderTopStyle, width: s.borderTopWidth, bg: s.backgroundColor }; })()"
    );
    check('空白日历格不显示虚线框', blankCellStyle && blankCellStyle.border === 'none' && blankCellStyle.width === '0px', JSON.stringify(blankCellStyle));
    await click('.cal-cell.today');
    check('今日明细可见', (await evaluate("document.querySelectorAll('.day-detail .entry-row').length")) === 1);
    check('日历已移除顶部汇总卡', (await evaluate("document.querySelectorAll('.summary-grid').length")) === 0);
    const todayFrame = await evaluate(
      "(() => { const c = document.querySelector('.cal-cell.today'); const s = getComputedStyle(c); return { shadow: s.boxShadow, outline: s.outlineStyle }; })()"
    );
    check('当天不再用框框起来', todayFrame && todayFrame.shadow === 'none' && todayFrame.outline === 'none', JSON.stringify(todayFrame));
    check(
      '今天按净支出着色',
      /heat-expense-/.test(await evaluate("document.querySelector('.cal-cell.today').className"))
    );
    check(
      '今天格子显示净额',
      /^-/.test((await evaluate("(document.querySelector('.cal-cell.today .cal-amt') || {}).textContent || ''")))
    );
    check('日历有净收支图例', (await evaluate("document.querySelectorAll('.cal-legend span').length")) === 3);

    await click('[data-act="add-for-day"]');
    check('补记带出所选日期', (await evaluate("document.querySelector('#dateInput') && document.querySelector('#dateInput').value")) === todayStr);
    await click('[data-act="cancel-edit"]');
    check('取消补记回到日历', (await evaluate('location.hash')) === '#/calendar');

    await click('[data-act="add-for-day"]');
    await setValue('#amountInput', '5');
    await setValue('#noteInput', '补记测试');
    await submit('#entryForm');
    check('补记保存后回到日历', (await evaluate('location.hash')) === '#/calendar');
    check('补记后今日明细更新', (await evaluate("document.querySelectorAll('.day-detail .entry-row').length")) === 2);
    const cleaned = await evaluate(
      "(() => { const row = [...document.querySelectorAll('.day-detail .entry-row')].find(r => ((r.querySelector('.entry-note') || {}).textContent || '').indexOf('补记测试') !== -1); if (!row) return 'NOT_FOUND'; row.querySelector('.entry-del').click(); return 'ok'; })()"
    );
    await wait(350);
    check('清理补记测试账目', cleaned === 'ok' && (await readEntries()).length === 1);

    await click('.tabbar a[href="#/settings"]');
    check('设置页有微信账单导入入口', (await evaluate("!!document.querySelector('[data-act=import-wechat]')")) === true);
    check(
      '设置页已移除自动记账/预算/示例数据/关于',
      (await evaluate("document.querySelectorAll('[data-act=toggle-automation], [data-act=seed-sample], [data-budget], [data-act=parse-test]').length")) === 0 &&
        (await evaluate("(document.querySelector('.page') || {}).textContent.indexOf('关于') === -1")) === true
    );
    await click('.tabbar a[href="#/list"]');
    await click('.tabbar a[href="#/settings"]');

    console.log('\n[8] 统计');
    await click('.tabbar a[href="#/stats"]');
    check('统计页有环形图', (await evaluate("document.querySelectorAll('.donut circle').length")) >= 2);
    check('月模式显示每日净额折线图', (await evaluate("document.querySelectorAll('.net-line-chart .net-line').length")) >= 1);
    check('统计页不再显示汇总卡', (await evaluate("document.querySelectorAll('.summary-grid').length")) === 0);
    check('统计页不再显示趋势柱', (await evaluate("document.querySelectorAll('.trend-chart rect').length")) === 0);
    check('默认月模式', (await evaluate("(document.querySelector('[data-act=\"stats-mode\"].active') || {}).textContent")) === '月');
    check('统计页不再显示预算', (await evaluate("document.querySelectorAll('.budget, .budget-cat-row').length")) === 0);

    await click('[data-act="stats-type"][data-type="income"]');
    check('环形图可切换收入', (await evaluate("(document.querySelector('[data-act=\"stats-type\"].active') || {}).textContent")) === '收入');
    await click('[data-act="stats-type"][data-type="expense"]');

    await click('[data-act="stats-mode"][data-mode="year"]');
    check('切到年模式', (await evaluate("(document.querySelector('[data-act=\"stats-mode\"].active') || {}).textContent")) === '年');
    check('年模式有 12 个月净额排行', (await evaluate("document.querySelectorAll('.net-rank-row').length")) === 12);
    check('年模式不再显示分类排行', (await evaluate("document.querySelectorAll('.rank-row').length")) === 0);
    check('年模式写入设置', (await readSettings()).statsMode === 'year');
    await page.send('Page.reload');
    await sleep(900);
    check(
      '刷新后记住上次统计模式',
      (await evaluate("(document.querySelector('[data-act=\"stats-mode\"].active') || {}).textContent")) === '年'
    );
    await click('[data-act="stats-mode"][data-mode="month"]');

    console.log('\n[9] 分类管理与迁移');
    await click('.tabbar a[href="#/settings"]');
    await click('[data-act="new-cat"][data-type="expense"]');
    check('打开新增分类弹窗', (await evaluate("document.querySelector('[data-form=\"category\"]') ? 1 : 0")) === 1);
    await setValue('[data-form="category"] input[name="name"]', '宠物');
    await setValue('[data-form="category"] input[name="icon"]', '🐈');
    await submit('[data-form="category"]');
    const settingsAfterCat = await readSettings();
    check('新分类已保存', settingsAfterCat.categories.some((c) => c.name === '宠物'));
    check('设置页显示新分类', (await evaluate("[...document.querySelectorAll('.cat-manage-name')].some(e => e.textContent === '宠物')")) === true);

    await evaluate("location.hash = '#/add'; 'ok'");
    await wait(400);
    await setValue('#amountInput', '5');
    const picked = await evaluate(
      "(() => { const b = [...document.querySelectorAll('#catGrid .cat')].find(e => e.textContent.includes('宠物')); if (!b) return 'NOT_FOUND'; b.click(); return 'ok'; })()"
    );
    check('可选到新分类', picked === 'ok');
    await submit('#entryForm');
    check('用新分类记一笔', (await evaluate("document.querySelectorAll('.entry-row').length")) === 2);

    await click('.tabbar a[href="#/settings"]');
    const deleteClicked = await evaluate(
      "(() => { const row = [...document.querySelectorAll('.cat-manage-row')].find(r => (r.querySelector('.cat-manage-name') || {}).textContent === '宠物'); if (!row) return 'NOT_FOUND'; row.querySelector('[data-act=\"delete-cat\"]').click(); return 'ok'; })()"
    );
    check('删除分类需要迁移', deleteClicked === 'ok' && (await evaluate("document.querySelector('[data-form=\"delete-cat\"] select[name=\"target\"]') ? 1 : 0")) === 1);
    await setValue('[data-form="delete-cat"] select[name="target"]', 'food');
    await submit('[data-form="delete-cat"]');
    const settingsAfterDelete = await readSettings();
    check('分类已删除', !settingsAfterDelete.categories.some((c) => c.name === '宠物'));
    entries = await readEntries();
    const migrated = entries.find((e) => e.amountCents === 500);
    check('账目迁移到餐饮', migrated && migrated.categoryId === 'food');
    check('迁移后账目数不变', entries.length === 2);

    console.log('\n[10] 导出');
    await click('[data-act="export-json"]');
    await wait(800);
    let files = await readdir(downloadDir).catch(() => []);
    const jsonFile = files.find((f) => /^记账备份-.*\.json$/.test(f));
    check('生成 JSON 备份文件', !!jsonFile, files.join(','));
    if (jsonFile) {
      const backup = JSON.parse(await readFile(resolve(downloadDir, jsonFile), 'utf8'));
      check('备份包含 2 笔账目', Array.isArray(backup.entries) && backup.entries.length === 2);
    }
    await click('[data-act="export-csv"]');
    await wait(800);
    files = await readdir(downloadDir).catch(() => []);
    const csvFile = files.find((f) => /^记账数据-.*\.csv$/.test(f));
    check('生成 CSV 文件', !!csvFile, files.join(','));
    if (csvFile) {
      const csvText = await readFile(resolve(downloadDir, csvFile), 'utf8');
      check('CSV 带 BOM 与表头', csvText.startsWith('\uFEFF日期,时间,类型,分类,金额,备注'));
      check('CSV 金额无千分位', csvText.indexOf('30.00') !== -1);
    }

    console.log('\n[11] 导入 JSON（合并 / 覆盖 / 重复跳过）');
    await setFile('#jsonFile', fixtureMerge);
    check('打开导入弹窗', (await evaluate("document.querySelector('[data-form=\"import-json\"]') ? 1 : 0")) === 1);
    check('忽略无效记录', (await evaluate("(document.querySelector('[data-form=\"import-json\"] .modal-text') || {}).textContent || ''")).indexOf('可导入 1 笔') !== -1);
    await submit('[data-form="import-json"]');
    check('合并导入后 3 笔', (await readEntries()).length === 3);
    await setFile('#jsonFile', fixtureMerge);
    await submit('[data-form="import-json"]');
    check('重复导入不新增', (await readEntries()).length === 3);

    await setFile('#jsonFile', fixtureReplace);
    await evaluate("document.querySelector('input[name=\"mode\"][value=\"replace\"]').checked = true; 'ok'");
    await submit('[data-form="import-json"]');
    entries = await readEntries();
    check('覆盖导入只剩 1 笔', entries.length === 1 && entries[0].id === 'replace-1');

    console.log('\n[12] 导入 CSV');
    await setFile('#csvFile', fixtureCsv);
    check('打开 CSV 导入弹窗', (await evaluate("document.querySelector('[data-form=\"import-csv\"]') ? 1 : 0")) === 1);
    await submit('[data-form="import-csv"]');
    entries = await readEntries();
    check('CSV 导入 2 笔', entries.length === 3, String(entries.length));
    const csvEntry = entries.find((e) => e.note === 'CSV 导入');
    check('CSV 金额与分类正确', csvEntry && csvEntry.amountCents === 1250 && csvEntry.categoryId === 'food');
    const unknownEntry = entries.find((e) => e.note === '测试未知分类');
    check('未知收入分类归入其他', unknownEntry && unknownEntry.categoryId === 'other-income');

    console.log('\n[13] 清空账目');
    await click('.tabbar a[href="#/settings"]');
    await click('[data-act="clear-all"]');
    await submit('[data-form="clear-all"]');
    check('清空后明细为空', (await evaluate("document.querySelectorAll('.entry-row').length")) === 0);
    check('清空后存储为空数组', (await readEntries()).length === 0);
    const finalSettings = await readSettings();
    check('清空后保留分类', finalSettings.categories.length >= 14);

    console.log('\n[14] 主题与月份导航');
    await click('.topbar [data-act="toggle-theme"]');
    check('切换为深色主题', (await evaluate("document.documentElement.getAttribute('data-theme')")) === 'dark');
    check('主题写入设置', (await readSettings()).theme === 'dark');
    await page.send('Page.reload');
    await sleep(900);
    check('刷新后保持深色', (await evaluate("document.documentElement.getAttribute('data-theme')")) === 'dark');
    await click('.topbar [data-act="toggle-theme"]');
    check('切回浅色主题', (await evaluate("document.documentElement.getAttribute('data-theme')")) === 'light');

    await click('.tabbar a[href="#/list"]');
    await click('[data-act="list-view"][data-view="month"]');
    const currentLabel = await evaluate(
      "(() => { const d = new Date(); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月'; })()"
    );
    await click('[data-act="month-prev"]');
    const prevLabel = await evaluate("(document.querySelector('.month-label') || {}).textContent || ''");
    check('切换到上个月', prevLabel !== '' && prevLabel !== currentLabel, prevLabel);
    await click('.month-label');
    check('回到本月', (await evaluate("(document.querySelector('.month-label') || {}).textContent")) === currentLabel);

    console.log('\n[15] 准备后续测试数据');
    await evaluate("DKA.store.seedSample(); 'ok'");
    const seeded = await readEntries();
    check('后续测试数据已准备', seeded.length > 10, String(seeded.length));
    console.log('\n[16] 分类改名');
    await click('.tabbar a[href="#/settings"]');
    const editClicked = await evaluate(
      "(() => { const row = [...document.querySelectorAll('.cat-manage-row')].find(r => (r.querySelector('.cat-manage-name') || {}).textContent === '餐饮'); if (!row) return 'NOT_FOUND'; row.querySelector('[data-act=\"edit-cat\"]').click(); return 'ok'; })()"
    );
    check('打开分类编辑', editClicked === 'ok');
    await setValue('[data-form="category"] input[name="name"]', '吃饭');
    await submit('[data-form="category"]');
    check('分类改名生效', (await readSettings()).categories.some((c) => c.name === '吃饭'));
    await click('.tabbar a[href="#/list"]');
    check(
      '历史账目跟随分类名',
      (await evaluate("[...document.querySelectorAll('.entry-cat')].some(e => e.textContent === '吃饭')")) === true
    );

    console.log('\n[18] 账户管理');
    await click('.tabbar a[href="#/settings"]');
    await click('[data-act="new-account"]');
    await setValue('[data-form="account"] input[name="name"]', '信用卡');
    await setValue('[data-form="account"] input[name="cardTail"]', '8888');
    await submit('[data-form="account"]');
    let settingsNow = await readSettings();
    const cardAccount = settingsNow.accounts.find((a) => a.name === '信用卡');
    check('新账户保存', !!cardAccount && cardAccount.cardTail === '8888');

    await evaluate("location.hash = '#/add'; 'ok'");
    await wait(400);
    await setValue('#amountInput', '10.00');
    await setValue('#accountInput', cardAccount.id);
    await submit('#entryForm');
    let entriesNow = await readEntries();
    check('手动账目使用指定账户', entriesNow.some((e) => e.accountId === cardAccount.id));

    await click('.tabbar a[href="#/settings"]');
    const deleteUsed = await evaluate(
      "(() => { const row = [...document.querySelectorAll('.cat-manage-row')].find(r => (r.querySelector('.cat-manage-name') || {}).textContent.indexOf('信用卡') === 0); if (!row) return 'NOT_FOUND'; row.querySelector('[data-act=\"delete-account\"]').click(); return 'ok'; })()"
    );
    const toastText = await evaluate(
      "document.querySelector('.toast-text') ? document.querySelector('.toast-text').textContent : ''"
    );
    check('有记录的账户不能删除', deleteUsed === 'ok' && toastText.indexOf('不能删除') !== -1);

    await click('[data-act="new-account"]');
    await setValue('[data-form="account"] input[name="name"]', '临时账户');
    await submit('[data-form="account"]');
    const tempAccount = (await readSettings()).accounts.find((a) => a.name === '临时账户');
    const deleteTemp = await evaluate(
      "(() => { const row = [...document.querySelectorAll('.cat-manage-row')].find(r => (r.querySelector('.cat-manage-name') || {}).textContent.indexOf('临时账户') === 0); if (!row) return 'NOT_FOUND'; row.querySelector('[data-act=\"delete-account\"]').click(); return 'ok'; })()"
    );
    check('未使用账户可删除', deleteTemp === 'ok' && (await evaluate("document.querySelector('[data-form=\"delete-account\"]') ? 1 : 0")) === 1);
    await submit('[data-form="delete-account"]');
    check('临时账户已删除', !(await readSettings()).accounts.some((a) => a.id === tempAccount.id));

    console.log('\n[19] 待确认与自动入账');
    const pendingSeed = await evaluate(`(() => {
      const date = DKA.core.todayStr();
      DKA.store.addPending({
        captureId: 'flow-p1', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '向“美团”付款 25.80元', postedAt: Date.now(),
        parsed: { type: 'expense', amountCents: 2580, merchant: '美团', date, accountId: 'wechat', categoryId: 'food', confidence: 0.95, transfer: false, refund: false, warnings: [], dedupeKey: 'flow-p1' }
      });
      return DKA.store.getPending().length;
    })()`);
    check('待确认记录已保存', pendingSeed === 1);

    await click('.tabbar a[href="#/list"]');
    check(
      '明细页出现待确认横幅',
      (await evaluate("(document.querySelector('.review-banner') || {}).textContent || ''")).indexOf('1 笔交易待确认') !== -1
    );
    check('导航显示待确认数量', (await evaluate("document.querySelector('[data-pending-badge]:not([hidden])').textContent")) === '1');
    await click('.review-banner');
    check('进入待确认页', (await evaluate('location.hash')) === '#/review');
    check('显示待确认卡片', (await evaluate("document.querySelectorAll('.review-card').length")) === 1);

    const beforeExpense = await evaluate('DKA.core.summarize(DKA.store.getEntries()).expenseCents');
    await click('[data-act="approve-pending"]');
    await wait(350);
    check('确认后待确认清空', (await readEntries()) && (await evaluate('DKA.store.getPending().length')) === 0);
    check(
      '确认后进入账目并带来源',
      (await evaluate(`DKA.store.getEntries().some(e => e.amountCents === 2580 && e.source && e.source.captureId === 'flow-p1')`)) === true
    );
    const afterExpense = await evaluate('DKA.core.summarize(DKA.store.getEntries()).expenseCents');
    check('确认后支出增加 25.80', afterExpense - beforeExpense === 2580);

    const transferExpenseBefore = afterExpense;
    await evaluate(`(() => {
      const date = DKA.core.todayStr();
      DKA.store.addPending({
        captureId: 'flow-p2', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '提现到银行卡 100.00元', postedAt: Date.now(),
        parsed: { type: 'transfer', amountCents: 10000, merchant: '提现', date, accountId: 'wechat', categoryId: 'transfer', confidence: 0.5, transfer: true, refund: false, warnings: ['疑似转账'], dedupeKey: 'flow-p2' }
      });
      location.hash = '#/list';
    })()`);
    await wait(300);
    await click('.review-banner');
    await click('[data-act="transfer-pending"]');
    await wait(300);
    check('打开转账设置弹窗', (await evaluate("document.querySelector('[data-form=\"transfer-pending\"]') ? 1 : 0")) === 1);
    await setValue('[data-form="transfer-pending"] select[name="from"]', 'wechat');
    await setValue('[data-form="transfer-pending"] select[name="to"]', 'bank');
    await submit('[data-form="transfer-pending"]');
    const transferEntry = (await readEntries()).find((e) => e.type === 'transfer');
    check('已记录账户间转账', !!transferEntry && transferEntry.fromAccountId === 'wechat' && transferEntry.toAccountId === 'bank');
    check('转账不增加支出', (await evaluate('DKA.core.summarize(DKA.store.getEntries()).expenseCents')) === transferExpenseBefore);

    await evaluate(`(() => {
      const date = DKA.core.todayStr();
      DKA.store.addPending({
        captureId: 'flow-p3', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '退款到账 25.80元', postedAt: Date.now(),
        parsed: { type: 'income', amountCents: 2580, merchant: '', date, accountId: 'wechat', categoryId: 'other-income', confidence: 0.5, transfer: false, refund: true, warnings: ['退款'], dedupeKey: 'flow-p3' }
      });
      location.hash = '#/list';
    })()`);
    await wait(300);
    await click('.review-banner');
    await click('[data-act="ignore-pending"]');
    check('退款可忽略且不进入账目', (await evaluate('DKA.store.getPending().length')) === 0);

    await evaluate(`(() => {
      const date = DKA.core.todayStr();
      ['flow-b1', 'flow-b2'].forEach((id, i) => {
        DKA.store.addPending({
          captureId: id, packageName: 'com.eg.android.AlipayGphone', appName: '支付宝', title: '支付宝',
          text: '付款 1.00元', postedAt: Date.now(),
          parsed: { type: 'expense', amountCents: 100 + i, merchant: '测试', date, accountId: 'alipay', categoryId: 'other', confidence: 0.95, transfer: false, refund: false, warnings: [], dedupeKey: id }
        });
      });
      location.hash = '#/list';
    })()`);
    await wait(300);
    await click('.review-banner');
    await click('[data-act="bulk-approve"]');
    check('批量确认清空待确认', (await evaluate('DKA.store.getPending().length')) === 0);

    await evaluate(`(() => {
      DKA.store.addPending({
        captureId: 'flow-persist', packageName: 'com.tencent.mm', appName: '微信', title: '微信支付',
        text: '向“美团”付款 9.90元', postedAt: Date.now(),
        parsed: { type: 'expense', amountCents: 990, merchant: '美团', date: DKA.core.todayStr(), accountId: 'wechat', categoryId: 'food', confidence: 0.95, transfer: false, refund: false, warnings: [], dedupeKey: 'flow-persist' }
      });
      return DKA.store.getPending().length;
    })()`);
    await page.send('Page.reload');
    await sleep(1000);
    check('刷新后待确认仍保留', (await evaluate('DKA.store.getPending().length')) === 1);
    const backup = await evaluate('DKA.store.exportBackup()');
    check('备份包含 v2 待确认', backup.version === 2 && Array.isArray(backup.pending) && backup.pending.length === 1);
    await evaluate('DKA.store.clearPending(); "ok"');

    console.log('\n[21] 旧版 v1 数据迁移');
    await evaluate(`(() => {
      const s = DKA.store.getSettings();
      delete s.accounts;
      delete s.automation;
      s.version = 1;
      const now = new Date().toISOString();
      const oldEntry = {
        id: 'v1-entry', type: 'expense', amountCents: 123, categoryId: 'other',
        date: DKA.core.todayStr(), note: '旧版账目', createdAt: now, updatedAt: now
      };
      localStorage.setItem('dka.settings.v1', JSON.stringify(s));
      localStorage.setItem('dka.entries.v1', JSON.stringify([oldEntry]));
      localStorage.removeItem('dka.pending.v1');
      location.reload();
    })()`);
    await sleep(1000);
    const migratedSettings = await readSettings();
    const migratedEntries = await readEntries();
    check('旧数据升级为 schema v2', migratedSettings.version === 2);
    check('自动补默认账户', Array.isArray(migratedSettings.accounts) && migratedSettings.accounts.length >= 4);
    check('旧账目补现金账户与手动来源', migratedEntries.some((e) => e.id === 'v1-entry' && e.accountId === 'cash' && e.source && e.source.kind === 'manual'));

    console.log('\n[22] 微信账单文件选择与预览');
    await click('.tabbar a[href="#/settings"]');
    const doc = await page.send('DOM.getDocument', { depth: -1 });
    const fileNode = await page.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#wechatFile' });
    await page.send('DOM.setFileInputFiles', {
      nodeId: fileNode.nodeId,
      files: [resolve(ROOT, 'tests/fixtures/wechat-import-sample.xlsx')],
    });
    await evaluate("document.querySelector('#wechatFile').dispatchEvent(new Event('change', { bubbles: true })); 'ok'");
    await sleep(900);
    check('微信账单预览弹窗打开', (await evaluate("(document.querySelector('.modal-title') || {}).textContent")) === '导入微信账单');
    check('预览显示可导入笔数和跳过行', (await evaluate("(document.querySelector('.modal') || {}).textContent || ''")).indexOf('2 笔') !== -1);
    await click('[data-act="close-modal"]');
    check('取消预览不写入账目', (await evaluate('DKA.store.getEntries().length')) === 1);

    const doc2 = await page.send('DOM.getDocument', { depth: -1 });
    const fileNode2 = await page.send('DOM.querySelector', { nodeId: doc2.root.nodeId, selector: '#wechatFile' });
    await page.send('DOM.setFileInputFiles', {
      nodeId: fileNode2.nodeId,
      files: [resolve(ROOT, 'tests/fixtures/wechat-import-sample.xlsx')],
    });
    await evaluate("document.querySelector('#wechatFile').dispatchEvent(new Event('change', { bubbles: true })); 'ok'");
    await sleep(900);
    await submit('[data-form="import-wechat"]');
    await sleep(500);
    const importedEntries = await readEntries();
    check('确认导入后写入 2 笔微信账单', importedEntries.length === 3);
    check(
      '导入账目带交易单号与 import 来源',
      importedEntries.some((e) => e.externalId === 'TEST-TX-1' && e.source && e.source.kind === 'import' && e.accountId === 'wechat')
    );

    const errors = logs.filter((line) => line.indexOf('EXCEPTION') !== -1 || line.indexOf('error') !== -1);
    check('页面无 JS 异常', errors.length === 0, errors.join(' | '));

    page.close();
    console.log('\n结果：' + passes + ' 通过，' + failures + ' 失败\n');
    process.exitCode = failures ? 1 : 0;
  } finally {
    chrome.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('自检失败:', err && err.message ? err.message : err);
  process.exit(1);
});
