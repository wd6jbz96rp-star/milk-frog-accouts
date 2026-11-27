'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../js/core.js');
const automation = require('../js/automation.js');

function settings(overrides) {
  const base = {
    categories: [
      { id: 'food', name: '餐饮', type: 'expense' },
      { id: 'transport', name: '交通', type: 'expense' },
      { id: 'shopping', name: '购物', type: 'expense' },
      { id: 'other', name: '其他', type: 'expense' },
      { id: 'other-income', name: '其他', type: 'income' },
      { id: 'salary', name: '工资', type: 'income' },
    ],
    accounts: [
      { id: 'cash', name: '现金' },
      { id: 'wechat', name: '微信' },
      { id: 'alipay', name: '支付宝' },
      { id: 'bank', name: '银行卡' },
      { id: 'bank-a', name: '招行', cardTail: '8888' },
      { id: 'bank-b', name: '工行', cardTail: '1234' },
    ],
    automation: {
      enabled: true,
      autoPostHighConfidence: true,
      captureAllApps: false,
      packageAccounts: {
        'com.tencent.mm': 'wechat',
        'com.eg.android.AlipayGphone': 'alipay',
        'com.unionpay': 'bank',
      },
      rules: [
        { id: 'r1', match: '美团', categoryId: 'food' },
        { id: 'r2', match: '滴滴', categoryId: 'transport' },
        { id: 'r3', match: '京东', categoryId: 'shopping' },
        { id: 'r4', match: '工资', categoryId: 'salary' },
      ],
    },
  };
  return Object.assign(base, overrides || {});
}

function capture(id, pkg, title, text) {
  return { id: id, packageName: pkg, appName: '', title: title, text: text, postedAt: Date.now() };
}

test('微信支付通知：金额、商户、分类、账户、自动入账', () => {
  const c = capture('c1', 'com.tencent.mm', '微信支付', '微信支付凭证：向“美团”付款 25.80元，支付成功');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'post');
  assert.equal(out.parsed.type, 'expense');
  assert.equal(out.parsed.amountCents, 2580);
  assert.equal(out.parsed.merchant, '美团');
  assert.equal(out.parsed.accountId, 'wechat');
  assert.equal(out.parsed.categoryId, 'food');
  assert.equal(out.parsed.confidence >= 0.9, true);
});

test('支付宝通知：商户、分类、账户', () => {
  const c = capture('c2', 'com.eg.android.AlipayGphone', '支付宝', '成功付款 12.50元 商户：滴滴出行');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'post');
  assert.equal(out.parsed.amountCents, 1250);
  assert.equal(out.parsed.merchant, '滴滴出行');
  assert.equal(out.parsed.accountId, 'alipay');
  assert.equal(out.parsed.categoryId, 'transport');
});

test('银行通知：尾号匹配账户，余额数字不当作金额', () => {
  const c = capture('c3', 'com.icbc', '工商银行', '您尾号8888的储蓄卡于11月26日12:34支出人民币100.00元，余额2,345.67元，商户：京东');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'post');
  assert.equal(out.parsed.amountCents, 10000);
  assert.equal(out.parsed.accountId, 'bank-a');
  assert.equal(out.parsed.merchant, '京东');
  assert.equal(out.parsed.categoryId, 'shopping');
});

test('银行尾号不匹配：进入待确认', () => {
  const c = capture('c4', 'com.icbc', '工商银行', '您尾号9999的储蓄卡支出人民币10.00元，商户：京东');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'pending');
  assert.equal(out.parsed.accountId, null);
  assert.equal(out.parsed.warnings.length > 0, true);
});

test('退款：待确认且不自动入账', () => {
  const c = capture('c5', 'com.tencent.mm', '微信支付', '退款到账 25.80元');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'pending');
  assert.equal(out.parsed.refund, true);
  assert.equal(out.parsed.type, 'income');
});

test('转账 / 提现：待确认且类型为 transfer', () => {
  const c = capture('c6', 'com.tencent.mm', '微信支付', '提现到银行卡 100.00元');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'pending');
  assert.equal(out.parsed.transfer, true);
  assert.equal(out.parsed.type, 'transfer');
});

test('验证码与营销通知被忽略', () => {
  const otp = automation.parseCapture(capture('c7', 'com.tencent.mm', '微信', '【验证码】123456，请勿泄露'), settings());
  assert.equal(otp.ignore, true);
  const promo = automation.parseCapture(capture('c8', 'com.tencent.mm', '微信支付', '支付优惠活动：满100减20'), settings());
  assert.equal(promo.ignore, true);
});

test('金额选择：优先支付金额而不是日期/尾号/余额', () => {
  const c = capture('c9', 'com.chinamworld.main', '建设银行', '尾号1234 11月26日12:34 消费人民币35.60元 余额1,234.56元');
  const out = automation.parseCapture(c, settings());
  assert.equal(out.ignore, false);
  assert.equal(out.amountCents, 3560);
});

test('自动入账关闭时全部进入待确认', () => {
  const s = settings();
  s.automation.autoPostHighConfidence = false;
  const out = automation.decide(capture('c10', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元'), s, [], []);
  assert.equal(out.action, 'pending');
});

test('同一 captureId 不重复处理', () => {
  const c = capture('c11', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  const existing = [
    {
      id: 'e1',
      type: 'expense',
      amountCents: 2580,
      categoryId: 'food',
      accountId: 'wechat',
      date: core.todayStr(),
      source: { kind: 'notification', captureId: 'c11' },
    },
  ];
  const out = automation.decide(c, settings(), existing, []);
  assert.equal(out.action, 'ignore');
});

test('相同指纹但不同 capture 的新通知仍直接入账', () => {
  const c = capture('c12', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  const first = automation.parseCapture(c, settings());
  const pending = [{ id: 'p1', captureId: 'old', parsed: first }];
  const out = automation.decide(c, settings(), [], pending);
  assert.equal(out.action, 'post');
});

test('同账户同日同金额已有手动账目时仍按通知直接入账', () => {
  const c = capture('c13', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  const entries = [
    {
      id: 'm1',
      type: 'expense',
      amountCents: 2580,
      categoryId: 'food',
      accountId: 'wechat',
      date: core.todayStr(),
      source: { kind: 'manual' },
    },
  ];
  const out = automation.decide(c, settings(), entries, []);
  assert.equal(out.action, 'post');
});

test('其他应用在不扩展监听时置信度低、进入待确认', () => {
  const c = capture('c14', 'com.example.other', '通知', '支付成功 8.00元');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.action, 'pending');
  assert.equal(out.parsed.accountId, null);
  assert.equal(out.parsed.confidence < 0.9, true);
});

test('工资到账：收入方向与工资分类', () => {
  const c = capture('c15', 'com.icbc', '工商银行', '工资到账 8,000.00元，尾号8888');
  const out = automation.decide(c, settings(), [], []);
  assert.equal(out.parsed.type, 'income');
  assert.equal(out.parsed.amountCents, 800000);
  assert.equal(out.parsed.categoryId, 'salary');
  assert.equal(out.parsed.accountId, 'bank-a');
});

test('fingerprint 稳定且包含关键字段', () => {
  const parsed = automation.parseCapture(capture('c16', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元'), settings());
  const key = automation.fingerprint(parsed);
  assert.equal(typeof key, 'string');
  assert.equal(key, automation.fingerprint(Object.assign({}, parsed)));
  assert.equal(key.includes('2580'), true);
});

test('同日同金额的两笔真实消费不会被误判为重复', () => {
  const first = capture('c20', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  first.key = 'notice-first';
  const firstDecision = automation.decide(first, settings(), [], []);
  assert.equal(firstDecision.action, 'post');

  const existing = [
    Object.assign({}, firstDecision.parsed, {
      id: 'e20',
      source: { kind: 'notification', captureId: 'c20' },
      dedupeKey: firstDecision.parsed.dedupeKey,
    }),
  ];
  const second = capture('c21', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  second.key = 'notice-second';
  const secondDecision = automation.decide(second, settings(), existing, []);
  assert.equal(secondDecision.action, 'post');

  const repeated = capture('c22', 'com.tencent.mm', '微信支付', '向“美团”付款 25.80元');
  repeated.key = 'notice-first';
  const repeatedDecision = automation.decide(repeated, settings(), existing, []);
  assert.equal(repeatedDecision.action, 'post');
});

test('相同指纹但不同 captureId 的连续通知全部直接入账', () => {
  const first = capture('dup-1', 'com.tencent.mm', '微信支付', '向“美团”付款 1.00元，支付成功');
  first.key = 'shared-key';
  const firstDecision = automation.decide(first, settings(), [], []);
  assert.equal(firstDecision.action, 'post');
  const existing = [
    Object.assign({}, firstDecision.parsed, {
      id: 'dup-entry',
      source: { kind: 'notification', captureId: 'dup-1' },
      dedupeKey: firstDecision.parsed.dedupeKey,
    }),
  ];
  const second = capture('dup-2', 'com.tencent.mm', '微信支付', '向“美团”付款 1.00元，支付成功');
  second.key = 'shared-key';
  const secondDecision = automation.decide(second, settings(), existing, []);
  assert.equal(secondDecision.action, 'post');
});

test('连续 5 笔相同金额通知都直接入账，不受前一笔影响', () => {
  const entries = [];
  for (let i = 0; i < 5; i += 1) {
    const c = capture('many-' + i, 'com.tencent.mm', '微信支付', '向“美团”付款 1.00元，支付成功');
    c.key = 'same-group-key';
    const decision = automation.decide(c, settings(), entries, []);
    assert.equal(decision.action, 'post');
    entries.push(
      Object.assign({}, decision.parsed, {
        id: 'many-entry-' + i,
        source: { kind: 'notification', captureId: c.id },
        dedupeKey: decision.parsed.dedupeKey,
      })
    );
  }
  assert.equal(entries.length, 5);
});
