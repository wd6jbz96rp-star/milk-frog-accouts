'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../js/core.js');

const iso = '2026-11-01T08:00:00.000Z';
const entry = (id, type, amountCents, categoryId, date, note) => ({
  id,
  type,
  amountCents,
  categoryId,
  date,
  note: note || '',
  createdAt: iso,
  updatedAt: iso,
});

test('parseAmountToCents 支持常见输入', () => {
  assert.deepEqual(core.parseAmountToCents('12.3'), { ok: true, cents: 1230 });
  assert.deepEqual(core.parseAmountToCents('12'), { ok: true, cents: 1200 });
  assert.deepEqual(core.parseAmountToCents('0.01'), { ok: true, cents: 1 });
  assert.deepEqual(core.parseAmountToCents('¥1,234.56'), { ok: true, cents: 123456 });
  assert.deepEqual(core.parseAmountToCents('￥ ９９．９'), { ok: true, cents: 9990 });
  assert.deepEqual(core.parseAmountToCents('.5'), { ok: true, cents: 50 });
  assert.deepEqual(core.parseAmountToCents('12.'), { ok: true, cents: 1200 });
  assert.deepEqual(core.parseAmountToCents('0.1'), { ok: true, cents: 10 });
});

test('parseAmountToCents 拒绝非法金额', () => {
  ['', '0', '0.00', '-5', 'abc', '1.234', '1e3', '1.2.3', '1000000000'].forEach((raw) => {
    const res = core.parseAmountToCents(raw);
    assert.equal(res.ok, false, 'should reject: ' + raw);
    assert.equal(typeof res.error, 'string');
  });
});

test('金额以分计算，不产生浮点误差', () => {
  const a = core.parseAmountToCents('0.1').cents;
  const b = core.parseAmountToCents('0.2').cents;
  assert.equal(a + b, 30);
  assert.equal(core.parseAmountToCents('999999999.99').cents, 99999999999);
});

test('formatCents / centsToPlain / 紧凑格式', () => {
  assert.equal(core.formatCents(1230), '12.30');
  assert.equal(core.formatCents(123456789), '1,234,567.89');
  assert.equal(core.formatCents(-1230), '-12.30');
  assert.equal(core.formatCents(0), '0.00');
  assert.equal(core.centsToPlain(1230), '12.30');
  assert.equal(core.centsToPlain(123456789), '1234567.89');
  assert.equal(core.formatCentsCompact(123456), '1.2k');
  assert.equal(core.formatCentsCompact(123456000), '123万');
  assert.equal(core.formatCentsCompact(12345600), '12.3万');
  assert.equal(core.shortCents(3000000), '3.0万');
  assert.equal(core.shortCents(500), '5.0');
});

test('日期校验与推算', () => {
  assert.equal(core.isValidDateStr('2024-02-29'), true);
  assert.equal(core.isValidDateStr('2023-02-29'), false);
  assert.equal(core.isValidDateStr('2026-13-01'), false);
  assert.equal(core.isValidDateStr('2026-1-1'), false);
  assert.equal(core.daysInMonth('2024-02'), 29);
  assert.equal(core.addMonths('2026-01', -1), '2025-12');
  assert.equal(core.addMonths('2026-12', 1), '2027-01');
  assert.equal(core.monthOf('2026-11-26'), '2026-11');
  assert.equal(core.shiftDate('2026-11-01', -1), '2026-10-31');
  assert.equal(core.relativeDayLabel('2026-11-26', '2026-11-26'), '今天');
  assert.equal(core.relativeDayLabel('2026-11-25', '2026-11-26'), '昨天');
  assert.equal(core.weekdayName('2026-11-26'), '周四');
});

test('日历网格以周一开头且排满整周', () => {
  const cells = core.calendarCells('2026-11', 1);
  assert.equal(cells.length % 7, 0);
  assert.equal(cells.length, 42);
  assert.equal(cells[0], null);
  assert.equal(cells[6], '2026-11-01');
  assert.equal(cells[35], '2026-11-30');
  assert.equal(cells[41], null);
  assert.deepEqual(core.weekdayHeaders(1), ['一', '二', '三', '四', '五', '六', '日']);
});

test('月度汇总、筛选与分组', () => {
  const all = [
    entry('1', 'expense', 1000, 'food', '2026-11-01'),
    entry('2', 'expense', 2000, 'food', '2026-11-01', '午饭'),
    entry('3', 'income', 50000, 'salary', '2026-11-05'),
    entry('4', 'expense', 3000, 'transport', '2026-10-10'),
  ];

  assert.deepEqual(core.summarize(all), {
    incomeCents: 50000,
    expenseCents: 6000,
    balanceCents: 44000,
    count: 4,
  });

  const nov = core.inMonth(all, '2026-11');
  assert.equal(nov.length, 3);

  const expenses = core.filterEntries(nov, { type: 'expense' });
  assert.equal(expenses.length, 2);

  const byFood = core.filterEntries(nov, { categoryId: 'food' });
  assert.equal(byFood.length, 2);

  const byKeyword = core.filterEntries(nov, {
    keyword: '午',
    categoryName: () => '',
  });
  assert.equal(byKeyword.length, 1);

  const byCategoryName = core.filterEntries(nov, {
    keyword: '工资',
    categoryName: (id) => (id === 'salary' ? '工资' : ''),
  });
  assert.equal(byCategoryName.length, 1);

  const groups = core.groupByDate(nov);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].date, '2026-11-05');
  assert.equal(groups[0].incomeCents, 50000);
  assert.equal(groups[1].date, '2026-11-01');
  assert.equal(groups[1].expenseCents, 3000);
});

test('分类聚合与占比', () => {
  const all = [
    entry('1', 'expense', 1000, 'food', '2026-11-01'),
    entry('2', 'expense', 2000, 'food', '2026-11-02'),
    entry('3', 'expense', 3000, 'transport', '2026-11-03'),
    entry('4', 'income', 50000, 'salary', '2026-11-05'),
  ];
  const totals = core.categoryTotals(all, 'expense');
  assert.equal(totals.length, 2);
  assert.equal(totals[0].categoryId, 'food');
  assert.equal(totals[0].cents, 3000);
  assert.equal(totals[0].count, 2);
  assert.equal(totals[0].share, 0.5);

  const income = core.categoryTotals(all, 'income');
  assert.equal(income.length, 1);
  assert.equal(income[0].share, 1);

  const daily = core.dailyTotals(all);
  assert.equal(daily['2026-11-01'].expenseCents, 1000);
  assert.equal(daily['2026-11-05'].incomeCents, 50000);
  assert.equal(daily['2026-11-05'].netCents, 50000);
});

test('趋势、日均与单日最高', () => {
  const all = [
    entry('1', 'expense', 3100, 'food', '2026-11-01'),
    entry('2', 'expense', 2000, 'food', '2026-11-02'),
    entry('3', 'income', 50000, 'salary', '2026-11-05'),
    entry('4', 'expense', 10000, 'transport', '2026-10-10'),
  ];
  const trend = core.trendData(all, '2026-11', 6);
  assert.equal(trend.length, 6);
  assert.equal(trend[0].month, '2026-06');
  assert.equal(trend[5].month, '2026-11');
  assert.equal(trend[4].month, '2026-10');
  assert.equal(trend[4].expenseCents, 10000);
  assert.equal(trend[5].expenseCents, 5100);
  assert.equal(trend[5].incomeCents, 50000);

  assert.equal(core.averageDailyExpense(all, '2026-10', '2026-11-26'), 323);
  assert.equal(core.maxDailyExpense(all, '2026-11'), 3100);
  assert.equal(core.daysElapsed('2026-11', '2026-11-26'), 26);
});

test('预算状态计算', () => {
  assert.deepEqual(core.budgetStatus(1000, null), {
    hasBudget: false,
    ratio: 0,
    remainingCents: 0,
    overCents: 0,
    over: false,
  });

  const normal = core.budgetStatus(30000, 100000);
  assert.equal(normal.hasBudget, true);
  assert.equal(normal.ratio, 0.3);
  assert.equal(normal.remainingCents, 70000);
  assert.equal(normal.over, false);

  const over = core.budgetStatus(120000, 100000);
  assert.equal(over.over, true);
  assert.equal(over.overCents, 20000);
  assert.equal(over.remainingCents, -20000);
});

test('CSV 导出与解析往返（含逗号、引号、换行）', () => {
  const note = '午饭, "加蛋"\n第二行';
  const list = [Object.assign(entry('a', 'expense', 1234, 'food', '2026-11-01', note), { time: '09:30' })];
  const csv = core.toCsv(list, { categoryName: () => '餐饮' });
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.ok(csv.indexOf('"午饭, ""加蛋""\n第二行"') !== -1);

  const rows = core.parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['日期', '时间', '类型', '分类', '金额', '备注']);
  assert.equal(rows[1][1], '09:30');
  assert.equal(rows[1][5], note);

  const parsed = core.csvToEntries(csv, {
    categories: [{ id: 'food', name: '餐饮', type: 'expense' }],
    now: new Date('2026-11-26T00:00:00Z'),
  });
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].amountCents, 1234);
  assert.equal(parsed.entries[0].categoryId, 'food');
  assert.equal(parsed.entries[0].date, '2026-11-01');
  assert.equal(parsed.entries[0].time, '09:30');
  assert.equal(parsed.entries[0].note, note);
});

test('CSV 导入容错：无表头、未知分类、坏行', () => {
  const text = ['2026/11/01,支出,餐饮,12.34,午饭', '2026-11-02,收入,稿费,200,unknown', 'bad,row'].join('\n');
  const parsed = core.csvToEntries(text, {
    categories: [{ id: 'food', name: '餐饮', type: 'expense' }],
  });
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0].categoryId, 'food');
  assert.equal(parsed.entries[1].type, 'income');
  assert.equal(parsed.entries[1].categoryId, 'other-income');
  assert.deepEqual(parsed.unknownCategories, ['稿费']);
  assert.equal(parsed.skipped, 1);
});

test('备份校验与合并', () => {
  assert.equal(core.validateBackup(null).ok, false);
  assert.equal(core.validateBackup({ entries: 'x' }).ok, false);

  const backup = {
    entries: [
      {
        id: 'ok-1',
        type: 'expense',
        amountCents: 1234,
        categoryId: 'food',
        date: '2026-11-01',
        note: 'ok',
        createdAt: iso,
        updatedAt: iso,
      },
      { id: 'bad-1', type: 'expense', amountCents: 0, date: '2026-11-01' },
      { id: 'bad-2', type: 'expense', amountCents: 100, date: '2026-02-30' },
      { id: 'ok-2', type: 'income', amount: 12.34, date: '2026-11-02' },
    ],
    settings: { categories: [] },
  };
  const validated = core.validateBackup(backup);
  assert.equal(validated.ok, true);
  assert.equal(validated.entries.length, 2);
  assert.equal(validated.skipped, 2);
  assert.equal(validated.entries[1].amountCents, 1234);
  assert.equal(validated.entries[1].categoryId, 'other');

  const duplicated = core.validateBackup({
    entries: [backup.entries[0], { ...backup.entries[0], note: 'dup' }],
  });
  assert.equal(duplicated.entries.length, 1);
  assert.equal(duplicated.skipped, 1);

  const current = [entry('a', 'expense', 1000, 'food', '2026-11-01')];
  const newer = { ...current[0], amountCents: 2000, updatedAt: '2026-11-02T00:00:00.000Z' };
  const older = { ...current[0], amountCents: 3000, updatedAt: '2026-10-01T00:00:00.000Z' };
  const merged = core.mergeEntries(current, [newer, older, entry('b', 'expense', 500, 'food', '2026-11-03')]);
  assert.equal(merged.updated, 1);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.added, 1);
  const a = merged.entries.find((e) => e.id === 'a');
  assert.equal(a.amountCents, 2000);
});

test('排序稳定：日期倒序，同日按创建时间倒序', () => {
  const list = [
    { ...entry('a', 'expense', 100, 'food', '2026-11-01'), createdAt: '2026-11-01T01:00:00.000Z' },
    { ...entry('b', 'expense', 100, 'food', '2026-11-02'), createdAt: '2026-11-02T01:00:00.000Z' },
    { ...entry('c', 'expense', 100, 'food', '2026-11-01'), createdAt: '2026-11-01T05:00:00.000Z' },
  ];
  const sorted = core.sortEntries(list);
  assert.deepEqual(
    sorted.map((e) => e.id),
    ['b', 'c', 'a']
  );
});

test('CSV 解析忽略 BOM 与空行', () => {
  const rows = core.parseCsv('\uFEFFa,b\r\n1,2\r\n\r\n');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['1', '2'],
  ]);
});

test('normalizeDateToken 兼容多种写法', () => {
  assert.equal(core.normalizeDateToken('2026-11-26'), '2026-11-26');
  assert.equal(core.normalizeDateToken('2026/1/5'), '2026-01-05');
  assert.equal(core.normalizeDateToken('2026.11.26'), '2026-11-26');
  assert.equal(core.normalizeDateToken('2026年11月26日'), '2026-11-26');
  assert.equal(core.normalizeDateToken('2026-02-30'), null);
});

test('转账不计入收支统计与日历', () => {
  const list = [
    entry('1', 'expense', 1000, 'food', '2026-11-01'),
    entry('2', 'income', 5000, 'salary', '2026-11-02'),
    { ...entry('3', 'expense', 2000, 'transfer', '2026-11-03'), type: 'transfer', fromAccountId: 'wechat', toAccountId: 'bank' },
  ];
  const sum = core.summarize(list);
  assert.equal(sum.expenseCents, 1000);
  assert.equal(sum.incomeCents, 5000);
  assert.equal(sum.count, 2);

  const daily = core.dailyTotals(list);
  assert.equal(daily['2026-11-03'], undefined);

  const categories = core.categoryTotals(list, 'expense');
  assert.equal(categories.length, 1);
  assert.equal(categories[0].categoryId, 'food');

  const trend = core.trendData(list, '2026-11', 1);
  assert.equal(trend[0].expenseCents, 1000);
  assert.equal(trend[0].incomeCents, 5000);

  const csv = core.toCsv(list, { categoryName: () => '餐饮' });
  assert.equal(csv.indexOf('转账'), -1);
});

test('normalizeEntry 保留账户、来源、去重键和转账字段', () => {
  const expense = core.normalizeEntry({
    type: 'expense',
    amountCents: 1234,
    categoryId: 'food',
    date: '2026-11-01',
    accountId: 'wechat',
    dedupeKey: 'k1',
    source: { kind: 'notification', packageName: 'com.tencent.mm', appName: '微信', captureId: 'c1', confidence: 0.95 },
  });
  assert.equal(expense.accountId, 'wechat');
  assert.equal(expense.source.kind, 'notification');
  assert.equal(expense.source.captureId, 'c1');
  assert.equal(expense.dedupeKey, 'k1');

  const transfer = core.normalizeEntry({
    type: 'transfer',
    amountCents: 5000,
    date: '2026-11-02',
    accountId: 'wechat',
    fromAccountId: 'wechat',
    toAccountId: 'bank',
  });
  assert.equal(transfer.type, 'transfer');
  assert.equal(transfer.categoryId, 'transfer');
  assert.equal(transfer.fromAccountId, 'wechat');
  assert.equal(transfer.toAccountId, 'bank');

  assert.equal(core.normalizeEntry({ type: 'unknown', amountCents: 1, date: '2026-11-01' }), null);
});

test('备份保留待确认原始数据并允许旧版无 pending', () => {
  const v2 = core.validateBackup({
    version: 2,
    entries: [],
    pending: [{ id: 'p1', parsed: { type: 'expense', amountCents: 100, date: '2026-11-01' } }],
    settings: {},
  });
  assert.equal(v2.pendingRaw.length, 1);

  const v1 = core.validateBackup({ version: 1, entries: [] });
  assert.equal(v1.ok, true);
  assert.deepEqual(v1.pendingRaw, []);
});

test('同一天按交易时间倒序，无时间账目排最后', () => {
  const base = { type: 'expense', amountCents: 100, categoryId: 'food', date: '2026-11-27' };
  const list = [
    Object.assign({}, base, { id: 'a', time: '09:00' }),
    Object.assign({}, base, { id: 'b', time: '18:30' }),
    Object.assign({}, base, { id: 'c' }),
    Object.assign({}, base, { id: 'd', time: '12:00' }),
  ];
  const sorted = core.sortEntries(list);
  assert.deepEqual(sorted.map((e) => e.id), ['b', 'd', 'a', 'c']);
});

test('normalizeEntry 接受合法时间并丢弃非法时间', () => {
  const withTime = core.normalizeEntry({
    type: 'expense',
    amountCents: 100,
    categoryId: 'food',
    date: '2026-11-27',
    time: '08:05',
  });
  assert.equal(withTime.time, '08:05');

  const badTime = core.normalizeEntry({
    type: 'expense',
    amountCents: 100,
    categoryId: 'food',
    date: '2026-11-27',
    time: '25:99',
  });
  assert.equal(badTime.time, undefined);
});

test('CSV 兼容旧表头并保留新时间列', () => {
  const oldCsv = '日期,类型,分类,金额,备注\n2026-11-01,支出,餐饮,12.00,旧表';
  const oldParsed = core.csvToEntries(oldCsv, {
    categories: [{ id: 'food', name: '餐饮', type: 'expense' }],
  });
  assert.equal(oldParsed.entries.length, 1);
  assert.equal(oldParsed.entries[0].time, undefined);

  const newCsv = '日期,时间,类型,分类,金额,备注\n2026-11-01,08:05,支出,餐饮,12.00,新表';
  const newParsed = core.csvToEntries(newCsv, {
    categories: [{ id: 'food', name: '餐饮', type: 'expense' }],
  });
  assert.equal(newParsed.entries[0].time, '08:05');
});

test('年度/月度净额序列按收入减支出聚合', () => {
  const list = [
    entry('a', 'expense', 1000, 'food', '2026-01-05'),
    entry('b', 'income', 3000, 'salary', '2026-01-05'),
    entry('c', 'expense', 500, 'food', '2026-02-10'),
    entry('d', 'expense', 700, 'food', '2027-01-01'),
  ];
  const yearEntries = core.inYear(list, '2026');
  assert.equal(yearEntries.length, 3);
  assert.equal(core.yearLabel('2026'), '2026年');

  const months = core.monthlyNetSeries(list, '2026');
  assert.equal(months.length, 12);
  assert.equal(months[0].netCents, 2000);
  assert.equal(months[1].netCents, -500);
  assert.equal(months[11].netCents, 0);

  const days = core.dailyNetSeries(list, '2026-01');
  assert.equal(days.length, 31);
  assert.equal(days[4].netCents, 2000);
  assert.equal(days[0].netCents, 0);
});
