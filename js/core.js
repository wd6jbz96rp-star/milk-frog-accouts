/* 每日记账 · 纯逻辑层（无 DOM、无存储依赖，可在浏览器与 Node 中复用） */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DKA = root.DKA || {};
    root.DKA.core = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EXPENSE = 'expense';
  const INCOME = 'income';
  const TRANSFER = 'transfer';
  const MAX_AMOUNT_CENTS = 99999999999; // 999,999,999.99 元

  const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

  /* ---------------- 基础工具 ---------------- */

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function groupThousands(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function uid() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (err) {
      /* ignore */
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /* ---------------- 金额 ---------------- */

  function normalizeAmountInput(raw) {
    if (raw === null || raw === undefined) return '';
    let s = String(raw).trim();
    if (!s) return '';
    // 全角数字 / 全角句号 / 全角逗号
    s = s
      .replace(/[\uFF10-\uFF19]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
      })
      .replace(/[．。]/g, '.')
      .replace(/[，、]/g, ',');
    // 去掉货币符号、单位、千分位与空白
    s = s.replace(/[¥￥$元圆\s,]/g, '');
    return s;
  }

  /**
   * 解析用户输入的金额为整数分。
   * @returns {{ok:true,cents:number}|{ok:false,error:string}}
   */
  function parseAmountToCents(raw) {
    const s = normalizeAmountInput(raw);
    if (!s) return { ok: false, error: '请输入金额' };
    if (s.startsWith('-')) return { ok: false, error: '金额需大于 0' };
    const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m) return { ok: false, error: '金额格式不正确' };
    const intPart = m[1] || '0';
    const frac = m[2] || '';
    if (!intPart && !frac) return { ok: false, error: '请输入金额' };
    if (frac.length > 2) return { ok: false, error: '最多保留两位小数' };
    if (intPart.length > 9) return { ok: false, error: '金额过大' };
    const cents = parseInt(intPart, 10) * 100 + parseInt((frac + '00').slice(0, 2), 10);
    if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, error: '金额需大于 0' };
    if (cents > MAX_AMOUNT_CENTS) return { ok: false, error: '金额过大' };
    return { ok: true, cents: cents };
  }

  function formatCents(cents) {
    let n = Number(cents);
    if (!Number.isFinite(n)) n = 0;
    const neg = n < 0;
    const abs = Math.round(Math.abs(n));
    const yuan = Math.floor(abs / 100);
    const fen = abs % 100;
    return (neg ? '-' : '') + groupThousands(yuan) + '.' + pad2(fen);
  }

  /** 无千分位的两位小数字符串，便于 CSV / 输入框使用 */
  function centsToPlain(cents) {
    let n = Number(cents);
    if (!Number.isFinite(n)) n = 0;
    const neg = n < 0;
    const abs = Math.round(Math.abs(n));
    return (neg ? '-' : '') + Math.floor(abs / 100) + '.' + pad2(abs % 100);
  }

  /** 图表坐标轴用的紧凑金额，例如 1.2万 / 3.4k */
  function formatCentsCompact(cents) {
    const yuan = Math.abs(Number(cents) || 0) / 100;
    if (yuan >= 10000) {
      const wan = yuan / 10000;
      return (wan >= 100 ? wan.toFixed(0) : wan.toFixed(1)) + '万';
    }
    if (yuan >= 1000) return (yuan / 1000).toFixed(1) + 'k';
    return String(Math.round(yuan));
  }

  function shortCents(cents) {
    const yuan = Math.abs(Number(cents) || 0) / 100;
    if (yuan >= 10000) return (yuan / 10000).toFixed(1) + '万';
    if (yuan >= 100) return String(Math.round(yuan));
    return yuan.toFixed(yuan < 10 ? 1 : 0);
  }

  function toBudgetCents(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n);
  }

  /* ---------------- 日期 ---------------- */

  function isValidMonthKey(s) {
    return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  }

  function isValidDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const parts = s.split('-').map(Number);
    const y = parts[0];
    const mo = parts[1];
    const d = parts[2];
    if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
    return d <= daysInMonth(y + '-' + pad2(mo));
  }

  function daysInMonth(monthKey) {
    const parts = String(monthKey).split('-').map(Number);
    return new Date(parts[0], parts[1], 0).getDate();
  }

  function monthOf(dateStr) {
    return String(dateStr || '').slice(0, 7);
  }

  function todayStr(now) {
    const d = now || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function isValidTimeStr(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  function nowTimeStr(now) {
    const d = now || new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function currentMonth(now) {
    return todayStr(now).slice(0, 7);
  }

  function addMonths(monthKey, delta) {
    const parts = String(monthKey).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  function monthLabel(monthKey) {
    const parts = String(monthKey).split('-').map(Number);
    return parts[0] + '年' + parts[1] + '月';
  }

  function monthShortLabel(monthKey) {
    const parts = String(monthKey).split('-').map(Number);
    return parts[1] + '月';
  }

  function dateLabel(dateStr) {
    const parts = String(dateStr).split('-').map(Number);
    return parts[1] + '月' + parts[2] + '日';
  }

  function weekdayName(dateStr) {
    const parts = String(dateStr).split('-').map(Number);
    return WEEKDAY_NAMES[new Date(parts[0], parts[1] - 1, parts[2]).getDay()];
  }

  function relativeDayLabel(dateStr, today) {
    const base = today || todayStr();
    if (dateStr === base) return '今天';
    if (dateStr === shiftDate(base, -1)) return '昨天';
    if (dateStr === shiftDate(base, 1)) return '明天';
    return dateLabel(dateStr) + ' ' + weekdayName(dateStr);
  }

  function shiftDate(dateStr, delta) {
    const parts = String(dateStr).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2] + delta);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function weekdayHeaders(weekStart) {
    const start = Number.isInteger(weekStart) ? weekStart : 1;
    const out = [];
    for (let i = 0; i < 7; i += 1) out.push(WEEKDAY_SHORT[(start + i) % 7]);
    return out;
  }

  /** 返回排满整周的日期数组，首尾用 null 补齐 */
  function calendarCells(monthKey, weekStart) {
    const start = Number.isInteger(weekStart) ? weekStart : 1;
    const parts = String(monthKey).split('-').map(Number);
    const first = new Date(parts[0], parts[1] - 1, 1);
    const lead = (first.getDay() - start + 7) % 7;
    const total = daysInMonth(monthKey);
    const cells = [];
    for (let i = 0; i < lead; i += 1) cells.push(null);
    for (let d = 1; d <= total; d += 1) cells.push(monthKey + '-' + pad2(d));
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }

  function daysElapsed(monthKey, today) {
    const cur = monthOf(today || todayStr());
    if (monthKey < cur) return daysInMonth(monthKey);
    if (monthKey === cur) {
      const t = today || todayStr();
      return Number(t.slice(8, 10)) || 1;
    }
    return 0;
  }

  /* ---------------- 统计聚合 ---------------- */

  function sortEntries(entries) {
    return (entries || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      const at = isValidTimeStr(a.time) ? a.time : null;
      const bt = isValidTimeStr(b.time) ? b.time : null;
      if (at && bt && at !== bt) return at < bt ? 1 : -1;
      if (at && !bt) return -1;
      if (!at && bt) return 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }

  function isTransfer(entry) {
    return !!entry && entry.type === TRANSFER;
  }

  function summarize(entries) {
    let income = 0;
    let expense = 0;
    let count = 0;
    (entries || []).forEach(function (e) {
      if (isTransfer(e)) return;
      count += 1;
      if (e.type === INCOME) income += e.amountCents;
      else if (e.type === EXPENSE) expense += e.amountCents;
    });
    return {
      incomeCents: income,
      expenseCents: expense,
      balanceCents: income - expense,
      count: count,
    };
  }

  function inMonth(entries, month) {
    return (entries || []).filter(function (e) {
      return monthOf(e.date) === month;
    });
  }

  /**
   * @param {Array} entries
   * @param {{month?:string,type?:string,categoryId?:string,keyword?:string,categoryName?:function}} opts
   */
  function filterEntries(entries, opts) {
    const o = opts || {};
    const month = o.month || null;
    const type = o.type && o.type !== 'all' ? o.type : null;
    const categoryId = o.categoryId && o.categoryId !== 'all' ? o.categoryId : null;
    const keyword = String(o.keyword || '').trim().toLowerCase();
    const categoryName = typeof o.categoryName === 'function' ? o.categoryName : function () {
      return '';
    };
    return (entries || []).filter(function (e) {
      if (month && monthOf(e.date) !== month) return false;
      if (type && e.type !== type) return false;
      if (categoryId && e.categoryId !== categoryId) return false;
      if (keyword) {
        const hay = ((e.note || '') + ' ' + categoryName(e.categoryId)).toLowerCase();
        if (hay.indexOf(keyword) === -1) return false;
      }
      return true;
    });
  }

  function groupByDate(entries) {
    const sorted = sortEntries(entries);
    const map = new Map();
    sorted.forEach(function (e) {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date).push(e);
    });
    const out = [];
    map.forEach(function (list, date) {
      let income = 0;
      let expense = 0;
      list.forEach(function (e) {
        if (isTransfer(e)) return;
        if (e.type === INCOME) income += e.amountCents;
        else if (e.type === EXPENSE) expense += e.amountCents;
      });
      out.push({
        date: date,
        entries: list,
        incomeCents: income,
        expenseCents: expense,
        netCents: income - expense,
      });
    });
    return out;
  }

  function categoryTotals(entries, type) {
    const map = new Map();
    let total = 0;
    (entries || []).forEach(function (e) {
      if (isTransfer(e)) return;
      if (type && e.type !== type) return;
      total += e.amountCents;
      const cur = map.get(e.categoryId) || { categoryId: e.categoryId, cents: 0, count: 0 };
      cur.cents += e.amountCents;
      cur.count += 1;
      map.set(e.categoryId, cur);
    });
    const list = [];
    map.forEach(function (v) {
      list.push({
        categoryId: v.categoryId,
        cents: v.cents,
        count: v.count,
        share: total > 0 ? v.cents / total : 0,
      });
    });
    return list.sort(function (a, b) {
      return b.cents - a.cents;
    });
  }

  function dailyTotals(entries) {
    const out = {};
    (entries || []).forEach(function (e) {
      if (isTransfer(e)) return;
      const key = e.date;
      if (!out[key]) out[key] = { expenseCents: 0, incomeCents: 0, netCents: 0, count: 0 };
      if (e.type === INCOME) out[key].incomeCents += e.amountCents;
      else if (e.type === EXPENSE) out[key].expenseCents += e.amountCents;
      out[key].netCents = out[key].incomeCents - out[key].expenseCents;
      out[key].count += 1;
    });
    return out;
  }

  function inYear(entries, yearKey) {
    const y = String(yearKey || '').slice(0, 4);
    return (entries || []).filter(function (e) {
      return String(e.date || '').slice(0, 4) === y;
    });
  }

  function yearLabel(yearKey) {
    return String(yearKey || '').slice(0, 4) + '年';
  }

  function monthlyNetSeries(entries, yearKey) {
    const year = String(yearKey || '').slice(0, 4);
    const out = [];
    for (let m = 1; m <= 12; m += 1) {
      const key = year + '-' + pad2(m);
      const sum = summarize(inMonth(entries, key));
      out.push({
        month: key,
        incomeCents: sum.incomeCents,
        expenseCents: sum.expenseCents,
        netCents: sum.incomeCents - sum.expenseCents,
        count: sum.count,
      });
    }
    return out;
  }

  function dailyNetSeries(entries, monthKey) {
    const month = String(monthKey || '').slice(0, 7);
    const totals = dailyTotals(inMonth(entries, month));
    const totalDays = daysInMonth(month);
    const out = [];
    for (let d = 1; d <= totalDays; d += 1) {
      const date = month + '-' + pad2(d);
      const t = totals[date];
      out.push({
        date: date,
        incomeCents: t ? t.incomeCents : 0,
        expenseCents: t ? t.expenseCents : 0,
        netCents: t ? t.incomeCents - t.expenseCents : 0,
        count: t ? t.count : 0,
      });
    }
    return out;
  }

  function trendData(entries, endMonth, count) {
    const n = Math.max(1, count || 6);
    const months = [];
    for (let i = n - 1; i >= 0; i -= 1) {
      const key = addMonths(endMonth, -i);
      months.push({ month: key, incomeCents: 0, expenseCents: 0 });
    }
    const index = new Map();
    months.forEach(function (m, i) {
      index.set(m.month, i);
    });
    (entries || []).forEach(function (e) {
      if (isTransfer(e)) return;
      const i = index.get(monthOf(e.date));
      if (i === undefined) return;
      if (e.type === INCOME) months[i].incomeCents += e.amountCents;
      else if (e.type === EXPENSE) months[i].expenseCents += e.amountCents;
    });
    return months;
  }

  function averageDailyExpense(entries, month, today) {
    const sum = summarize(inMonth(entries, month));
    const elapsed = daysElapsed(month, today);
    if (elapsed <= 0) return 0;
    return Math.round(sum.expenseCents / elapsed);
  }

  function maxDailyExpense(entries, month) {
    const totals = dailyTotals(inMonth(entries, month));
    let max = 0;
    Object.keys(totals).forEach(function (k) {
      if (totals[k].expenseCents > max) max = totals[k].expenseCents;
    });
    return max;
  }

  function budgetStatus(spentCents, budgetCents) {
    const budget = Number(budgetCents);
    if (!Number.isFinite(budget) || budget <= 0) {
      return { hasBudget: false, ratio: 0, remainingCents: 0, overCents: 0, over: false };
    }
    return {
      hasBudget: true,
      ratio: spentCents / budget,
      remainingCents: budget - spentCents,
      overCents: Math.max(0, spentCents - budget),
      over: spentCents > budget,
    };
  }

  /* ---------------- CSV ---------------- */

  function escapeCsvField(value) {
    const s = value === null || value === undefined ? '' : String(value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(entries, opts) {
    const o = opts || {};
    const categoryName = typeof o.categoryName === 'function' ? o.categoryName : function () {
      return '';
    };
    const withBom = o.bom !== false;
    const lines = ['日期,时间,类型,分类,金额,备注'];
    sortEntries(entries).forEach(function (e) {
      if (isTransfer(e)) return;
      lines.push(
        [
          e.date,
          e.time || '',
          e.type === INCOME ? '收入' : '支出',
          escapeCsvField(categoryName(e.categoryId)),
          centsToPlain(e.amountCents),
          escapeCsvField(e.note || ''),
        ].join(',')
      );
    });
    return (withBom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n';
  }

  /** RFC 4180 风格解析，支持引号、逗号、换行与 BOM */
  function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (inQuotes) {
        if (c === '"') {
          if (src[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        field += c;
        i += 1;
        continue;
      }
      if (c === '"') {
        inQuotes = true;
        i += 1;
        continue;
      }
      if (c === ',') {
        row.push(field);
        field = '';
        i += 1;
        continue;
      }
      if (c === '\r') {
        if (src[i + 1] === '\n') i += 1;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i += 1;
        continue;
      }
      if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i += 1;
        continue;
      }
      field += c;
      i += 1;
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter(function (r) {
      return r.length > 0 && !(r.length === 1 && String(r[0]).trim() === '');
    });
  }

  function normalizeDateToken(raw) {
    const t = String(raw || '')
      .trim()
      .replace(/[./年]/g, '-')
      .replace(/月/g, '-')
      .replace(/日/g, '');
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (!m) return null;
    const ds = m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
    return isValidDateStr(ds) ? ds : null;
  }

  function typeFromLabel(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (['收入', 'income', 'in', '收', '入'].indexOf(s) !== -1) return INCOME;
    if (['支出', 'expense', 'out', '支', '出'].indexOf(s) !== -1) return EXPENSE;
    return null;
  }

  /**
   * 将 CSV 文本转换为账目。
   * @param {string} text
   * @param {{categories?:Array,resolveCategory?:function,now?:Date,makeId?:function}} opts
   */
  function csvToEntries(text, opts) {
    const o = opts || {};
    const categories = Array.isArray(o.categories) ? o.categories : [];
    const resolveCategory = typeof o.resolveCategory === 'function' ? o.resolveCategory : null;
    const now = o.now || new Date();
    const makeId = typeof o.makeId === 'function' ? o.makeId : uid;
    const rows = parseCsv(text);
    const result = { entries: [], skipped: 0, unknownCategories: [] };
    if (!rows.length) return result;

    let map = { date: 0, time: -1, type: 1, category: 2, amount: 3, note: 4 };
    let start = 0;
    const header = rows[0].map(function (h) {
      return String(h).trim();
    });
    const findCol = function (kw) {
      return header.findIndex(function (h) {
        return h.indexOf(kw) !== -1;
      });
    };
    const dateCol = findCol('日期');
    if (dateCol !== -1) {
      const timeCol = findCol('时间');
      const typeCol = findCol('类型');
      const catCol = findCol('分类');
      const amountCol = findCol('金额');
      const noteCol = findCol('备注');
      map = {
        date: dateCol,
        time: timeCol,
        type: typeCol,
        category: catCol,
        amount: amountCol,
        note: noteCol,
      };
      start = 1;
    }
    if (map.date === -1 || map.amount === -1) {
      return result;
    }

    const unknown = new Set();
    for (let r = start; r < rows.length; r += 1) {
      const row = rows[r];
      const get = function (idx) {
        if (idx < 0 || idx >= row.length) return '';
        return String(row[idx]).trim();
      };
      const date = normalizeDateToken(get(map.date));
      const parsed = parseAmountToCents(get(map.amount));
      if (!date || !parsed.ok) {
        result.skipped += 1;
        continue;
      }
      const type = typeFromLabel(get(map.type)) || EXPENSE;
      const catName = get(map.category);
      let categoryId = null;
      if (resolveCategory) categoryId = resolveCategory(catName, type);
      if (!categoryId) {
        const hit = categories.find(function (c) {
          return c.type === type && c.name === catName;
        });
        categoryId = hit ? hit.id : null;
      }
      if (!categoryId) {
        categoryId = type === INCOME ? 'other-income' : 'other';
        if (catName) unknown.add(catName);
      }
      const created = new Date(now.getTime() + r).toISOString();
      const time = get(map.time);
      result.entries.push({
        id: makeId(),
        type: type,
        amountCents: parsed.cents,
        categoryId: categoryId,
        date: date,
        time: isValidTimeStr(time) ? time : undefined,
        note: get(map.note).slice(0, 100),
        createdAt: created,
        updatedAt: created,
      });
    }
    result.unknownCategories = Array.from(unknown);
    return result;
  }

  /* ---------------- 备份 / 合并 ---------------- */

  function isIsoLike(s) {
    return typeof s === 'string' && s.length > 0 && !Number.isNaN(Date.parse(s));
  }

  const SOURCE_KINDS = ['manual', 'notification', 'sms', 'statement', 'recurring', 'ocr', 'import'];

  function normalizeSource(raw) {
    if (!isPlainObject(raw)) return { kind: 'manual' };
    const out = { kind: SOURCE_KINDS.indexOf(raw.kind) !== -1 ? raw.kind : 'manual' };
    ['packageName', 'appName', 'captureId'].forEach(function (key) {
      if (typeof raw[key] === 'string' && raw[key]) out[key] = raw[key].slice(0, 200);
    });
    if (Number.isFinite(raw.confidence)) {
      out.confidence = Math.max(0, Math.min(1, raw.confidence));
    }
    return out;
  }

  function normalizeEntry(raw) {
    if (!isPlainObject(raw)) return null;
    if (raw.type !== EXPENSE && raw.type !== INCOME && raw.type !== TRANSFER) return null;
    let cents = raw.amountCents;
    if (!Number.isInteger(cents) || cents <= 0) {
      if (typeof raw.amount === 'number' || typeof raw.amount === 'string') {
        const parsed = parseAmountToCents(raw.amount);
        cents = parsed.ok ? parsed.cents : NaN;
      }
    }
    if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_AMOUNT_CENTS) return null;
    if (!isValidDateStr(raw.date)) return null;
    const isTransferEntry = raw.type === TRANSFER;
    const categoryId = isTransferEntry
      ? 'transfer'
      : typeof raw.categoryId === 'string' && raw.categoryId
        ? raw.categoryId.slice(0, 64)
        : 'other';
    const accountId =
      typeof raw.accountId === 'string' && raw.accountId ? raw.accountId.slice(0, 64) : 'cash';
    const fromAccountId = isTransferEntry
      ? typeof raw.fromAccountId === 'string' && raw.fromAccountId
        ? raw.fromAccountId.slice(0, 64)
        : accountId
      : undefined;
    const toAccountId = isTransferEntry
      ? typeof raw.toAccountId === 'string' && raw.toAccountId
        ? raw.toAccountId.slice(0, 64)
        : accountId
      : undefined;
    const note = typeof raw.note === 'string' ? raw.note.slice(0, 100) : '';
    const id = typeof raw.id === 'string' && raw.id ? raw.id : uid();
    const createdAt = isIsoLike(raw.createdAt) ? raw.createdAt : new Date().toISOString();
    const updatedAt = isIsoLike(raw.updatedAt) ? raw.updatedAt : createdAt;
    const entry = {
      id: id,
      type: raw.type,
      amountCents: cents,
      categoryId: categoryId,
      accountId: accountId,
      date: raw.date,
      note: note,
      source: normalizeSource(raw.source),
      createdAt: createdAt,
      updatedAt: updatedAt,
    };
    if (isValidTimeStr(raw.time)) entry.time = raw.time;
    if (typeof raw.dedupeKey === 'string' && raw.dedupeKey) entry.dedupeKey = raw.dedupeKey.slice(0, 200);
    if (typeof raw.externalId === 'string' && raw.externalId) entry.externalId = raw.externalId.slice(0, 200);
    if (isTransferEntry) {
      entry.fromAccountId = fromAccountId;
      entry.toAccountId = toAccountId;
    }
    return entry;
  }

  function validateBackup(obj) {
    if (!isPlainObject(obj)) return { ok: false, error: '文件内容不是有效的备份对象' };
    if (!Array.isArray(obj.entries)) return { ok: false, error: '备份文件缺少 entries 数组' };
    const entries = [];
    const seen = new Set();
    let skipped = 0;
    obj.entries.forEach(function (raw) {
      const e = normalizeEntry(raw);
      if (!e || seen.has(e.id)) {
        skipped += 1;
        return;
      }
      seen.add(e.id);
      entries.push(e);
    });
    return {
      ok: true,
      entries: entries,
      skipped: skipped,
      settings: isPlainObject(obj.settings) ? obj.settings : null,
      pendingRaw: Array.isArray(obj.pending) ? obj.pending : [],
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : null,
    };
  }

  function mergeEntries(current, incoming) {
    const map = new Map();
    (current || []).forEach(function (e) {
      map.set(e.id, e);
    });
    let added = 0;
    let updated = 0;
    let skipped = 0;
    (incoming || []).forEach(function (e) {
      const cur = map.get(e.id);
      if (!cur) {
        map.set(e.id, e);
        added += 1;
        return;
      }
      const curTime = Date.parse(cur.updatedAt) || 0;
      const incTime = Date.parse(e.updatedAt) || 0;
      if (incTime > curTime) {
        map.set(e.id, e);
        updated += 1;
      } else {
        skipped += 1;
      }
    });
    return {
      entries: sortEntries(Array.from(map.values())),
      added: added,
      updated: updated,
      skipped: skipped,
    };
  }

  return {
    EXPENSE: EXPENSE,
    INCOME: INCOME,
    TRANSFER: TRANSFER,
    MAX_AMOUNT_CENTS: MAX_AMOUNT_CENTS,
    WEEKDAY_NAMES: WEEKDAY_NAMES,
    pad2: pad2,
    uid: uid,
    groupThousands: groupThousands,
    normalizeAmountInput: normalizeAmountInput,
    parseAmountToCents: parseAmountToCents,
    formatCents: formatCents,
    centsToPlain: centsToPlain,
    formatCentsCompact: formatCentsCompact,
    shortCents: shortCents,
    toBudgetCents: toBudgetCents,
    isValidMonthKey: isValidMonthKey,
    isValidDateStr: isValidDateStr,
    daysInMonth: daysInMonth,
    monthOf: monthOf,
    todayStr: todayStr,
    isValidTimeStr: isValidTimeStr,
    nowTimeStr: nowTimeStr,
    currentMonth: currentMonth,
    addMonths: addMonths,
    monthLabel: monthLabel,
    monthShortLabel: monthShortLabel,
    dateLabel: dateLabel,
    weekdayName: weekdayName,
    relativeDayLabel: relativeDayLabel,
    shiftDate: shiftDate,
    weekdayHeaders: weekdayHeaders,
    calendarCells: calendarCells,
    daysElapsed: daysElapsed,
    sortEntries: sortEntries,
    summarize: summarize,
    isTransfer: isTransfer,
    normalizeSource: normalizeSource,
    inMonth: inMonth,
    filterEntries: filterEntries,
    groupByDate: groupByDate,
    categoryTotals: categoryTotals,
    dailyTotals: dailyTotals,
    trendData: trendData,
    inYear: inYear,
    yearLabel: yearLabel,
    monthlyNetSeries: monthlyNetSeries,
    dailyNetSeries: dailyNetSeries,
    averageDailyExpense: averageDailyExpense,
    maxDailyExpense: maxDailyExpense,
    budgetStatus: budgetStatus,
    escapeCsvField: escapeCsvField,
    toCsv: toCsv,
    parseCsv: parseCsv,
    normalizeDateToken: normalizeDateToken,
    typeFromLabel: typeFromLabel,
    csvToEntries: csvToEntries,
    normalizeEntry: normalizeEntry,
    validateBackup: validateBackup,
    mergeEntries: mergeEntries,
  };
});
