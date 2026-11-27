/* 每日记账 · 微信支付 xlsx 账单导入（纯逻辑 + SheetJS 适配） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./core.js'), require('./automation.js'), root);
  } else {
    root.DKA = root.DKA || {};
    root.DKA.wechatImport = factory(root.DKA.core, root.DKA.automation, root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (core, automation, root) {
  'use strict';

  const ALIASES = {
    time: ['交易时间', '交易日期', '时间'],
    type: ['交易类型', '交易类别', '类型'],
    counterparty: ['交易对方', '商户名称', '对方名称', '交易对象'],
    item: ['商品', '商品说明', '交易说明', '商品名称'],
    direction: ['收/支', '收／支', '收/支/其他', '收支', '收支类型'],
    amount: ['金额(元)', '金额（元）', '金额', '交易金额(元)', '交易金额'],
    payment: ['支付方式', '付款方式'],
    status: ['当前状态', '交易状态', '状态'],
    transactionId: ['交易单号', '交易订单号', '微信支付订单号', '交易流水号', '微信订单号'],
    merchantId: ['商户单号', '商户订单号'],
    note: ['备注', '说明'],
  };

  const SKIP_TYPE_RE = /转账|退款|退货|撤销|还款|提现|充值|零钱通|理财通/;
  const SKIP_STATUS_RE = /退款|已撤销|已关闭|失败/;
  const EXTRA_RULES = [
    { match: '超市', categoryId: 'shopping' },
    { match: '便利店', categoryId: 'shopping' },
    { match: '餐厅', categoryId: 'food' },
    { match: '咖啡', categoryId: 'food' },
    { match: '奶茶', categoryId: 'food' },
    { match: '电影', categoryId: 'fun' },
    { match: '药房', categoryId: 'medical' },
    { match: '医院', categoryId: 'medical' },
    { match: '滴滴', categoryId: 'transport' },
    { match: '出行', categoryId: 'transport' },
    { match: '话费', categoryId: 'home' },
    { match: '电费', categoryId: 'home' },
    { match: '水费', categoryId: 'home' },
  ];

  const INCOME_RULES = [
    { match: '工资', categoryId: 'salary' },
    { match: '奖金', categoryId: 'bonus' },
    { match: '红包', categoryId: 'other-income' },
    { match: '理财', categoryId: 'invest' },
    { match: '收益', categoryId: 'invest' },
    { match: '兼职', categoryId: 'parttime' },
  ];

  function text(value) {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return '';
    return String(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function cell(row, index) {
    if (!row || index === undefined || index < 0) return '';
    return row[index];
  }

  function normHeader(value) {
    return text(value)
      .replace(/[（）()]/g, '')
      .replace(/[\/／\\]/g, '')
      .replace(/[：:＿_\-\s]/g, '')
      .toLowerCase();
  }

  function mapHeader(row) {
    const map = {};
    (row || []).forEach(function (value, index) {
      const key = normHeader(value);
      if (!key) return;
      Object.keys(ALIASES).forEach(function (field) {
        if (map[field] !== undefined) return;
        const hit = ALIASES[field].some(function (alias) {
          return normHeader(alias) === key;
        });
        if (hit) map[field] = index;
      });
    });
    return map;
  }

  function headerScore(map) {
    let score = 0;
    if (map.time !== undefined) score += 3;
    if (map.amount !== undefined) score += 3;
    if (map.direction !== undefined) score += 3;
    if (map.transactionId !== undefined) score += 2;
    if (map.counterparty !== undefined) score += 1;
    return score;
  }

  function findHeader(rows) {
    let best = { index: -1, map: null, score: 0 };
    const limit = Math.min(rows.length, 80);
    for (let i = 0; i < limit; i += 1) {
      const map = mapHeader(rows[i]);
      const score = headerScore(map);
      if (score > best.score) best = { index: i, map: map, score: score };
    }
    if (best.index < 0 || best.map.time === undefined || best.map.amount === undefined || best.map.direction === undefined) {
      return { index: -1, map: null };
    }
    return { index: best.index, map: best.map };
  }

  function parseAmount(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.round(Math.abs(value) * 100);
    const raw = text(value).replace(/[¥￥,，\s元块]/g, '').replace(/[^0-9.\-]/g, '');
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n === 0) return null;
    return Math.round(Math.abs(n) * 100);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function dateParts(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return {
        date: core.todayStr(value),
        time: pad2(value.getHours()) + ':' + pad2(value.getMinutes()),
      };
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      const d = new Date(Math.round((value - 25569) * 86400 * 1000));
      if (!isNaN(d.getTime())) return dateParts(d);
    }
    const s = text(value);
    const m = s.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?/);
    if (!m) return null;
    const date = m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
    if (!core.isValidDateStr(date)) return null;
    return {
      date: date,
      time: m[4] === undefined ? '' : pad2(Number(m[4])) + ':' + pad2(Number(m[5])),
    };
  }

  function categoryFor(type, haystack, settings) {
    const cats = (settings && settings.categories) || [];
    const byId = {};
    cats.forEach(function (c) {
      byId[c.id] = c;
    });
    const isIncome = type === core.INCOME;
    const fallback = isIncome ? 'other-income' : 'other';
    const rules = []
      .concat((settings && settings.automation && settings.automation.rules) || [])
      .concat(automation.DEFAULT_RULES || [])
      .concat(EXTRA_RULES)
      .concat(isIncome ? INCOME_RULES : [])
      .filter(function (r) {
        return r && r.match && byId[r.categoryId] && byId[r.categoryId].type === type;
      })
      .sort(function (a, b) {
        return String(b.match).length - String(a.match).length;
      });
    const textValue = String(haystack || '');
    for (let i = 0; i < rules.length; i += 1) {
      if (textValue.indexOf(String(rules[i].match)) !== -1) return rules[i].categoryId;
    }
    if (byId[fallback]) return fallback;
    const first = cats.find(function (c) {
      return c.type === type;
    });
    return first ? first.id : 'other';
  }

  function normalizeDirection(value) {
    return text(value).replace(/[／/\s]/g, '');
  }

  function parseRows(rows, options) {
    const opts = options || {};
    const settings = opts.settings || {};
    const header = findHeader(rows || []);
    if (header.index < 0) {
      return {
        ok: false,
        error: '没有找到微信账单表头（需要交易时间、金额、收/支列）',
        items: [],
        totalRows: 0,
        skipped: 0,
        skippedBy: {},
      };
    }
    const map = header.map;
    const existing = new Set();
    (opts.existingEntries || []).forEach(function (e) {
      if (e && e.externalId) existing.add(String(e.externalId));
    });
    const seen = new Set();
    const items = [];
    const skippedBy = { duplicate: 0, neutral: 0, special: 0, invalid: 0 };
    let totalRows = 0;

    for (let r = header.index + 1; r < rows.length; r += 1) {
      const row = rows[r] || [];
      if (!row.length || row.every(function (v) { return text(v) === ''; })) continue;
      const first = text(row[0]);
      if (/^共\d+笔记录/.test(first) || /^注[:：]/.test(first)) continue;
      totalRows += 1;

      const direction = normalizeDirection(cell(row, map.direction));
      if (direction === '不计收支' || direction === '其他' || direction === '不计') {
        skippedBy.neutral += 1;
        continue;
      }
      if (direction !== '收入' && direction !== '支出') {
        skippedBy.invalid += 1;
        continue;
      }

      const transactionId = text(cell(row, map.transactionId));
      if (!transactionId) {
        skippedBy.invalid += 1;
        continue;
      }
      if (seen.has(transactionId) || existing.has(transactionId)) {
        skippedBy.duplicate += 1;
        continue;
      }

      const typeText = text(cell(row, map.type));
      const statusText = text(cell(row, map.status));
      if (SKIP_TYPE_RE.test(typeText) || SKIP_STATUS_RE.test(statusText)) {
        skippedBy.special += 1;
        continue;
      }

      const amountCents = parseAmount(cell(row, map.amount));
      const when = dateParts(cell(row, map.time));
      if (!amountCents || !when) {
        skippedBy.invalid += 1;
        continue;
      }

      const counterparty = text(cell(row, map.counterparty));
      const item = text(cell(row, map.item));
      const merchant = counterparty || item || '微信支付';
      const type = direction === '收入' ? core.INCOME : core.EXPENSE;
      const haystack = [merchant, item, typeText, text(cell(row, map.note))].join(' ');
      let note = item && item !== '/' && item !== merchant ? item : '';
      if (!note && typeText && typeText !== '商户消费') note = typeText;
      const entry = {
        type: type,
        amountCents: amountCents,
        categoryId: categoryFor(type, haystack, settings),
        accountId: opts.accountId || 'wechat',
        date: when.date,
        note: note.slice(0, 100),
        externalId: transactionId.slice(0, 200),
        source: { kind: 'import', appName: '微信' },
      };
      if (when.time) entry.time = when.time;
      seen.add(transactionId);
      items.push(entry);
    }

    let incomeCents = 0;
    let expenseCents = 0;
    let dateMin = '';
    let dateMax = '';
    items.forEach(function (e) {
      if (e.type === core.INCOME) incomeCents += e.amountCents;
      else expenseCents += e.amountCents;
      if (!dateMin || e.date < dateMin) dateMin = e.date;
      if (!dateMax || e.date > dateMax) dateMax = e.date;
    });
    return {
      ok: true,
      items: items,
      totalRows: totalRows,
      skipped: skippedBy.duplicate + skippedBy.neutral + skippedBy.special + skippedBy.invalid,
      skippedBy: skippedBy,
      duplicateCount: skippedBy.duplicate,
      headerIndex: header.index,
      columns: map,
      dateMin: dateMin,
      dateMax: dateMax,
      incomeCents: incomeCents,
      expenseCents: expenseCents,
    };
  }

  function parseWorkbook(data, options) {
    const XLSX = root.XLSX;
    if (!XLSX) return { ok: false, error: 'xlsx 解析库未加载', items: [], skipped: 0, skippedBy: {} };
    try {
      const wb = XLSX.read(data, { type: 'array', cellDates: true });
      const name = wb.SheetNames && wb.SheetNames[0];
      if (!name) return { ok: false, error: 'Excel 文件没有工作表', items: [], skipped: 0, skippedBy: {} };
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
      return parseRows(rows, options);
    } catch (err) {
      return {
        ok: false,
        error: '无法读取 xlsx：' + (err && err.message ? err.message : '文件格式不正确'),
        items: [],
        skipped: 0,
        skippedBy: {},
      };
    }
  }

  return {
    ALIASES: ALIASES,
    findHeader: findHeader,
    parseRows: parseRows,
    parseWorkbook: parseWorkbook,
    parseAmount: parseAmount,
    dateParts: dateParts,
    categoryFor: categoryFor,
  };
});
