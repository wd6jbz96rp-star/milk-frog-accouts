/* 每日记账 · 自动记账解析与决策（纯逻辑，可在 Node 中测试） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./core.js'));
  } else {
    root.DKA = root.DKA || {};
    root.DKA.automation = factory(root.DKA.core);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (core) {
  'use strict';

  const KNOWN_APPS = {
    'com.tencent.mm': { name: '微信', accountId: 'wechat' },
    'com.eg.android.AlipayGphone': { name: '支付宝', accountId: 'alipay' },
    'com.unionpay': { name: '云闪付', accountId: 'bank' },
    'com.icbc': { name: '工商银行', accountId: 'bank' },
    'com.chinamworld.main': { name: '建设银行', accountId: 'bank' },
    'com.chinamworld.bocmbci': { name: '中国银行', accountId: 'bank' },
    'com.android.bankabc': { name: '农业银行', accountId: 'bank' },
    'com.bankcomm.Bankcomm': { name: '交通银行', accountId: 'bank' },
    'com.cmbchina.ccd.pluto.cmbActivity': { name: '招商银行', accountId: 'bank' },
    'cn.com.cmbc.newmbank': { name: '民生银行', accountId: 'bank' },
    'cn.com.spdb.mobilebank.per': { name: '浦发银行', accountId: 'bank' },
    'com.ecitic.bank.mobile': { name: '中信银行', accountId: 'bank' },
    'com.cebbank.mobile.cemb': { name: '光大银行', accountId: 'bank' },
    'com.pingan.paces.ccms': { name: '平安银行', accountId: 'bank' },
    'com.yitong.mbank.psbc': { name: '邮储银行', accountId: 'bank' },
    'com.cgbchina.xpt': { name: '广发银行', accountId: 'bank' },
  };

  const DEFAULT_RULES = [
    { match: '美团', categoryId: 'food' },
    { match: '饿了么', categoryId: 'food' },
    { match: '麦当劳', categoryId: 'food' },
    { match: '肯德基', categoryId: 'food' },
    { match: '星巴克', categoryId: 'food' },
    { match: '滴滴', categoryId: 'transport' },
    { match: '地铁', categoryId: 'transport' },
    { match: '公交', categoryId: 'transport' },
    { match: '淘宝', categoryId: 'shopping' },
    { match: '京东', categoryId: 'shopping' },
    { match: '拼多多', categoryId: 'shopping' },
    { match: '话费', categoryId: 'home' },
    { match: '电费', categoryId: 'home' },
    { match: '水费', categoryId: 'home' },
    { match: '电影', categoryId: 'fun' },
    { match: '药', categoryId: 'medical' },
  ];

  const EXPENSE_WORDS = ['支付', '付款', '消费', '支出', '扣款', '购买', '缴费', '转出'];
  const INCOME_WORDS = ['收款', '到账', '入账', '收入', '存入', '工资', '奖金', '转入'];
  const REFUND_WORDS = ['退款', '退货', '撤销'];
  const TRANSFER_WORDS = ['转账', '还款', '提现', '充值', '转出', '转入'];
  const IGNORE_WORDS = ['验证码', '动态码', '校验码', '短信密码', '账单已出', '还款提醒', '即将到期', '优惠活动', '支付失败', '交易关闭', '未支付', '待支付'];

  const AMOUNT_RE = /(?:¥|￥|RMB|CNY|人民币)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:元|块)?/g;
  const EXCLUDE_CONTEXT = /余额|额度|尾号|优惠|立减|积分|账单|验证码|可用|还款日|手续费/;

  function cleanText(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/\u00a0/g, ' ')
      .replace(/[\uFF01-\uFF5E]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  function containsAny(text, words) {
    return words.some(function (word) {
      return text.indexOf(word) !== -1;
    });
  }

  function keywordPositions(text, words) {
    const positions = [];
    words.forEach(function (word) {
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(word, from);
        if (idx === -1) break;
        positions.push(idx);
        from = idx + word.length;
      }
    });
    return positions;
  }

  function parseAmount(text) {
    const normalized = cleanText(text);
    const keywordPos = keywordPositions(
      normalized,
      EXPENSE_WORDS.concat(INCOME_WORDS, REFUND_WORDS, TRANSFER_WORDS)
    );
    const candidates = [];
    AMOUNT_RE.lastIndex = 0;
    let match;
    while ((match = AMOUNT_RE.exec(normalized)) !== null) {
      const raw = match[1];
      const start = match.index;
      const end = start + match[0].length;
      const before = normalized.slice(Math.max(0, start - 6), start);
      // 只检查金额前面的上下文：后面的「余额/优惠」不应导致真实支付金额被跳过
      if (EXCLUDE_CONTEXT.test(before)) continue;
      const hasUnit = /[元块]|¥|￥|RMB|CNY|人民币/.test(match[0]);
      const hasDecimal = raw.indexOf('.') !== -1;
      if (!hasUnit && !hasDecimal) continue;
      const value = core.parseAmountToCents(raw);
      if (!value.ok) continue;
      let score = hasUnit ? 3 : 0;
      if (hasDecimal) score += 1;
      let nearest = Infinity;
      keywordPos.forEach(function (pos) {
        nearest = Math.min(nearest, Math.abs(pos - start));
      });
      if (nearest <= 12) score += 3;
      else if (nearest <= 24) score += 1;
      candidates.push({ cents: value.cents, raw: raw, score: score, start: start });
    }
    if (!candidates.length) return { cents: null, raw: null, ambiguous: false };
    candidates.sort(function (a, b) {
      return b.score - a.score || a.start - b.start;
    });
    const best = candidates[0];
    const ambiguous =
      candidates.length > 1 &&
      candidates[1].score >= best.score - 1 &&
      candidates[1].cents !== best.cents;
    return { cents: best.cents, raw: best.raw, ambiguous: ambiguous };
  }

  function detectDirection(text) {
    const refund = containsAny(text, REFUND_WORDS);
    const transfer = containsAny(text, TRANSFER_WORDS);
    const expense = containsAny(text, EXPENSE_WORDS);
    const income = containsAny(text, INCOME_WORDS);
    let type = null;
    if (income && !expense) type = 'income';
    else if (expense && !income) type = 'expense';
    else if (expense && income) type = 'expense';
    else type = null;
    return {
      refund: refund,
      transfer: transfer,
      type: type,
      ambiguous: expense && income,
      hasDirection: expense || income || transfer || refund,
    };
  }

  function extractMerchant(text, title, appName) {
    const patterns = [
      /商户[：:]\s*([^，,。;；\n]{1,30})/,
      /收款方[：:]\s*([^，,。;；\n]{1,30})/,
      /付款方[：:]\s*([^，,。;；\n]{1,30})/,
      /付款给[：:]\s*([^，,。;；\n]{1,30})/,
      /收款人[：:]\s*([^，,。;；\n]{1,30})/,
      /向\s*([^，,。;；\n]{1,20}?)\s*(?:转账|付款|支付)/,
      /在\s*([^，,。;；\n]{1,20}?)\s*(?:消费|支付|付款)/,
      /来自\s*([^，,。;；\n]{1,20})/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (match && match[1]) {
        return match[1]
          .replace(/^[“”"'‘’《》]+|[“”"'‘’《》]+$/g, '')
          .replace(/[的了]$/, '')
          .trim()
          .slice(0, 40);
      }
    }
    const t = cleanText(title);
    if (t && t.length <= 40 && !/^(微信|微信支付|支付宝|云闪付|银行|通知|消息)$/.test(t) && t.indexOf(appName) === -1) {
      return t;
    }
    return '';
  }

  function resolveAccount(capture, settings, text) {
    const accounts = (settings.accounts || []).filter(function (a) {
      return a && a.id;
    });
    if (!accounts.length) return { accountId: null, warning: '没有可用账户' };
    const mapping = (settings.automation && settings.automation.packageAccounts) || {};
    let accountId = mapping[capture.packageName];
    if (!accountId && KNOWN_APPS[capture.packageName]) {
      accountId = KNOWN_APPS[capture.packageName].accountId;
    }
    let account = accountId
      ? accounts.find(function (a) {
          return a.id === accountId;
        })
      : null;
    const tail = /尾号\s*(\d{4})/.exec(text);
    if (tail) {
      const tailAccounts = accounts.filter(function (a) {
        return a.cardTail === tail[1];
      });
      if (tailAccounts.length === 1) {
        account = tailAccounts[0];
      } else if (tailAccounts.length > 1) {
        return { accountId: null, warning: '多个账户尾号相同' };
      } else if (accounts.some(function (a) { return a.cardTail; })) {
        // 用户配置了卡尾号但通知里的尾号对不上，不能猜账户
        return { accountId: null, warning: '未找到尾号 ' + tail[1] + ' 对应的账户' };
      }
    }
    if (!account) return { accountId: null, warning: '无法确定账户' };
    return { accountId: account.id };
  }

  function resolveCategory(parsed, settings, text) {
    if (parsed.type === 'transfer') return 'transfer';
    const categories = settings.categories || [];
    const rules = (settings.automation && settings.automation.rules) || [];
    const hay = (parsed.merchant + ' ' + text).toLowerCase();
    for (const rule of rules) {
      const cat = categories.find(function (c) {
        return c.id === rule.categoryId;
      });
      if (!cat || cat.type !== parsed.type) continue;
      if (hay.indexOf(String(rule.match || '').toLowerCase()) !== -1) return cat.id;
    }
    const preferredId = parsed.type === 'income' ? 'other-income' : 'other';
    const preferred = categories.find(function (c) {
      return c.id === preferredId && c.type === parsed.type;
    });
    if (preferred) return preferred.id;
    const fallback = categories.find(function (c) {
      return c.type === parsed.type;
    });
    return fallback ? fallback.id : preferredId;
  }

  function dateFromCapture(capture) {
    const ms = Number(capture.postedAt);
    return Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date();
  }

  function parseCapture(capture, settings) {
    const c = capture || {};
    const app = KNOWN_APPS[c.packageName] || null;
    const appName = app ? app.name : c.appName || '其他应用';
    const title = cleanText(c.title);
    const body = cleanText(c.text);
    const text = (title + ' ' + body).trim();
    if (!text) return { ignore: true, reason: '空通知', captureId: c.id, appName: appName };

    const ignored = IGNORE_WORDS.find(function (word) {
      return text.indexOf(word) !== -1;
    });
    if (ignored) return { ignore: true, reason: '忽略词：' + ignored, captureId: c.id, appName: appName };
    if (c.groupSummary) return { ignore: true, reason: '群组汇总', captureId: c.id, appName: appName };

    // 标题通常是「微信支付 / 支付宝」这类应用名，不能拿它判断收支方向
    const directionText = body || title;
    const amount = parseAmount(directionText) && parseAmount(directionText).cents ? parseAmount(directionText) : parseAmount(text);
    if (!amount.cents) return { ignore: true, reason: '没有识别到金额', captureId: c.id, appName: appName };

    const dir = detectDirection(directionText);
    let type = dir.type || 'expense';
    let refund = dir.refund;
    let transfer = dir.transfer;
    if (transfer) type = 'transfer';
    else if (refund) type = 'income';

    const merchant = extractMerchant(text, title, appName);
    const account = resolveAccount(c, settings, text);
    const occurred = dateFromCapture(c);
    const date = core.todayStr(occurred);
    const time = core.nowTimeStr(occurred);
    const warnings = [];
    if (amount.ambiguous) warnings.push('通知中有多个金额');
    if (dir.ambiguous) warnings.push('同时出现收入和支出关键词');
    if (!dir.hasDirection) warnings.push('未识别到收支方向');
    if (account.warning) warnings.push(account.warning);
    if (!merchant) warnings.push('未识别到商户');

    let confidence = app ? 0.55 : 0.3;
    if (amount.cents) confidence += 0.15;
    if (dir.hasDirection) confidence += 0.1;
    if (merchant) confidence += 0.1;
    if (account.accountId) confidence += 0.05;
    if (amount.ambiguous) confidence -= 0.2;
    if (dir.ambiguous) confidence -= 0.15;
    if (!merchant) confidence -= 0.05;
    if (!c.packageName) confidence -= 0.1;
    if (transfer || refund) confidence = Math.min(confidence, 0.5);
    confidence = Math.max(0, Math.min(0.98, confidence));

    const parsed = {
      captureId: c.id || null,
      packageName: c.packageName || '',
      appName: appName,
      title: title,
      text: body,
      postedAt: c.postedAt || null,
      notificationKey: c.key || '',
      type: type,
      amountCents: amount.cents,
      merchant: merchant || appName,
      date: date,
      time: time,
      accountId: account.accountId,
      categoryId: 'other',
      confidence: confidence,
      refund: refund,
      transfer: transfer,
      warnings: warnings,
      ignore: false,
    };
    parsed.categoryId = resolveCategory(parsed, settings, text);
    parsed.dedupeKey = fingerprint(parsed);
    return parsed;
  }

  function fingerprint(parsed) {
    const merchant = String(parsed.merchant || '')
      .toLowerCase()
      .replace(/\s+/g, '')
      .slice(0, 40);
    const identity = parsed.notificationKey || parsed.captureId || String(parsed.postedAt || '');
    return [
      parsed.type || 'expense',
      parsed.amountCents || 0,
      parsed.accountId || '-',
      parsed.date || '',
      merchant || '-',
      identity || '-',
    ].join('|');
  }

  function findDuplicate(parsed, capture, entries, pending) {
    const captureId = capture && capture.id;
    if (!captureId) return null;
    const entryHit = (entries || []).find(function (e) {
      return e.source && e.source.captureId === captureId;
    });
    if (entryHit) return { kind: 'exact', reason: '该通知已处理' };
    const pendingHit = (pending || []).find(function (p) {
      return p.captureId === captureId;
    });
    if (pendingHit) return { kind: 'exact', reason: '该通知已处理' };
    return null;
  }

  function decide(capture, settings, entries, pending) {
    const parsed = parseCapture(capture, settings);
    if (parsed.ignore) return { action: 'ignore', parsed: null, reason: parsed.reason };
    const duplicate = findDuplicate(parsed, capture, entries, pending);
    if (duplicate && duplicate.kind === 'exact') {
      return { action: 'ignore', parsed: parsed, reason: duplicate.reason };
    }
    if (duplicate && duplicate.kind === 'suspected') {
      parsed.warnings.push(duplicate.reason);
      return { action: 'pending', parsed: parsed, reason: duplicate.reason };
    }
    if (parsed.transfer) {
      return { action: 'pending', parsed: parsed, reason: '转账需要选择转出/转入账户' };
    }
    if (parsed.refund) {
      return { action: 'pending', parsed: parsed, reason: '退款需要确认冲销/记收入' };
    }
    if (!parsed.accountId) {
      return { action: 'pending', parsed: parsed, reason: '账户无法确定' };
    }
    const auto = settings.automation && settings.automation.autoPostHighConfidence;
    if (auto) {
      return { action: 'post', parsed: parsed, reason: '通知直接入账' };
    }
    return { action: 'pending', parsed: parsed, reason: '通知自动入账已关闭' };
  }

  function defaultRules() {
    return DEFAULT_RULES.map(function (r) {
      return { id: 'r_' + r.match, match: r.match, categoryId: r.categoryId };
    });
  }

  return {
    KNOWN_APPS: KNOWN_APPS,
    DEFAULT_RULES: DEFAULT_RULES,
    defaultRules: defaultRules,
    cleanText: cleanText,
    parseAmount: parseAmount,
    detectDirection: detectDirection,
    extractMerchant: extractMerchant,
    parseCapture: parseCapture,
    decide: decide,
    fingerprint: fingerprint,
    findDuplicate: findDuplicate,
  };
});
