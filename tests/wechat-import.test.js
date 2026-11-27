const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../js/core.js');
const importer = require('../js/wechat-import.js');

const settings = {
  categories: [
    { id: 'food', name: '餐饮', type: 'expense' },
    { id: 'other', name: '其他', type: 'expense' },
    { id: 'salary', name: '工资', type: 'income' },
    { id: 'other-income', name: '其他', type: 'income' },
  ],
  automation: { rules: [] },
};

function row(time, type, counterparty, item, direction, amount, status, id) {
  return [time, type, counterparty, item, direction, amount, '零钱', status, id, '', ''];
}

const header = ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号', '商户单号', '备注'];
const rows = [
  ['微信支付账单明细'],
  ['交易时间', '说明'],
  header,
  row('2026-11-01 12:30:00', '商户消费', '美团', '午餐', '支出', 12.5, '支付成功', 'TX-EXPENSE'),
  row('2026-11-01 13:00:00', '微信红包', '好友', '红包', '收入', 200, '已存入零钱', 'TX-INCOME'),
  row('2026-11-01 14:00:00', '转账', '好友', '转账', '收入', 1000, '已存入零钱', 'TX-TRANSFER'),
  row('2026-11-01 15:00:00', '淘宝平台-退款', '淘宝', '退款', '收入', 52.95, '已全额退款', 'TX-REFUND'),
  row('2026-11-01 15:00:01', '商户消费', '淘宝', '原订单', '支出', 52.95, '已全额退款', 'TX-REFUNDED-ORDER'),
  row('2026-11-01 12:30:00', '商户消费', '美团', '午餐', '支出', 12.5, '支付成功', 'TX-EXPENSE'),
  row('bad date', '商户消费', '美团', '午餐', '支出', 12.5, '支付成功', 'TX-BAD-DATE'),
];

test('识别微信账单表头并导入收支，跳过转账/退款/退款原单/重复/无效行', () => {
  const result = importer.parseRows(rows, { settings, accountId: 'wechat' });
  assert.equal(result.ok, true);
  assert.equal(result.headerIndex, 2);
  assert.equal(result.items.length, 2);
  assert.equal(result.totalRows, 7);
  assert.deepEqual(result.skippedBy, { duplicate: 1, neutral: 0, special: 3, invalid: 1 });
  assert.equal(result.items[0].type, 'expense');
  assert.equal(result.items[0].amountCents, 1250);
  assert.equal(result.items[0].date, '2026-11-01');
  assert.equal(result.items[0].time, '12:30');
  assert.equal(result.items[0].categoryId, 'food');
  assert.equal(result.items[0].accountId, 'wechat');
  assert.equal(result.items[0].externalId, 'TX-EXPENSE');
  assert.equal(result.items[1].type, 'income');
  assert.equal(result.items[1].categoryId, 'other-income');
  assert.equal(result.expenseCents, 1250);
  assert.equal(result.incomeCents, 20000);
});

test('按已有 externalId 跳过重复账单', () => {
  const result = importer.parseRows(rows, {
    settings,
    accountId: 'wechat',
    existingEntries: [{ externalId: 'TX-INCOME' }],
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.skippedBy.duplicate, 2);
});

test('Date 单元格与无表头元数据可解析', () => {
  const localRows = [
    ['微信支付账单明细'],
    header,
    [new Date(2026, 10, 2, 9, 5), '商户消费', '美团', '早餐', '支出', 8, '零钱', '支付成功', 'TX-DATE', '', ''],
  ];
  const result = importer.parseRows(localRows, { settings, accountId: 'wechat' });
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].date, '2026-11-02');
  assert.equal(result.items[0].time, '09:05');
});

test('normalizeEntry 保留 externalId 供导入幂等使用', () => {
  const entry = core.normalizeEntry({
    type: 'expense',
    amountCents: 100,
    date: '2026-11-01',
    externalId: 'TX-NORMALIZE',
  });
  assert.equal(entry.externalId, 'TX-NORMALIZE');
});
