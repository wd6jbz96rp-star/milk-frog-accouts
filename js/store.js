/* 奶娃记账 · 本地存储层 */
(function (root) {
  'use strict';

  const core = root.DKA.core;
  const automation = root.DKA.automation;
  const defaultCategories = root.DKA.defaultCategories;

  const KEYS = {
    entries: 'dka.entries.v1',
    settings: 'dka.settings.v1',
    pending: 'dka.pending.v1',
  };

  /**
   * 界面风格：只影响视觉（颜色/字体/圆角/阴影/纹理），不影响账目与页面结构。
   * id 与 html[data-style] / CSS token 一一对应；label/note/swatches 供设置页预览使用。
   */
  const UI_STYLES = [
    {
      id: 'cartoon-journal',
      label: '轻卡通手账',
      note: '奶油纸感 · 珊瑚色 · 圆润可爱',
      swatches: ['#fbf6ee', '#e8795a', '#5f9c7c'],
    },
    {
      id: 'natural-organic',
      label: '自然有机',
      note: '大地色 · 纸布质感 · 手工感',
      swatches: ['#faf6f1', '#5c4033', '#8b9d77'],
    },
    {
      id: 'macos-vibrancy',
      label: 'macOS 毛玻璃',
      note: '三层深灰 · 系统蓝 · 克制的通透',
      swatches: ['#1c1c1e', '#3a3a3c', '#0a84ff'],
    },
    {
      id: 'zen-garden',
      label: '枯山水',
      note: '沙白 · 苔绿 · 砂纹与留白',
      swatches: ['#f5f3ee', '#4a5548', '#8a9a7b'],
    },
    {
      id: 'hand-drawn-doodle',
      label: '手绘涂鸦',
      note: '奶白纸 · 虚线墨线 · 彩色硬影',
      swatches: ['#fffef5', '#2c2c2c', '#ff6b6b'],
    },
  ];
  const UI_STYLE_IDS = UI_STYLES.map(function (s) {
    return s.id;
  });
  const DEFAULT_UI_STYLE = 'cartoon-journal';

  const state = {
    entries: [],
    pending: [],
    settings: null,
    storageOk: true,
    storageError: '',
  };

  const tauriCore = (function () {
    try {
      return root.__TAURI__ && root.__TAURI__.core && typeof root.__TAURI__.core.invoke === 'function'
        ? root.__TAURI__.core
        : null;
    } catch (err) {
      return null;
    }
  })();
  const desktopBridge =
    root.DesktopBridge &&
    typeof root.DesktopBridge.loadState === 'function' &&
    typeof root.DesktopBridge.saveState === 'function'
      ? root.DesktopBridge
      : null;
  const useFileStorage = !!(tauriCore || desktopBridge);

  async function nativeLoad() {
    if (tauriCore) return tauriCore.invoke('load_state');
    if (desktopBridge) return desktopBridge.loadState();
    return null;
  }

  async function nativeSave(payload) {
    if (tauriCore) return tauriCore.invoke('save_state', { data: payload });
    if (desktopBridge) return desktopBridge.saveState(payload);
    return false;
  }

  let monthCache = null;
  const EMPTY_MONTH = [];

  function invalidateMonths() {
    monthCache = null;
  }

  let usable = (function () {
    try {
      const k = '__dka_probe__';
      root.localStorage.setItem(k, '1');
      root.localStorage.removeItem(k);
      return true;
    } catch (err) {
      return false;
    }
  })();

  function defaultAccounts() {
    return [
      { id: 'cash', name: '现金/未指定', icon: '💵', color: '#94a3b8', builtin: true },
      { id: 'wechat', name: '微信', icon: '💬', color: '#07c160', builtin: true },
      { id: 'alipay', name: '支付宝', icon: '🔵', color: '#1677ff', builtin: true },
      { id: 'bank', name: '银行卡', icon: '🏦', color: '#6366f1', builtin: true },
    ];
  }

  function defaultPackageAccounts() {
    return {
      'com.tencent.mm': 'wechat',
      'com.eg.android.AlipayGphone': 'alipay',
      'com.unionpay': 'bank',
    };
  }

  function defaultAutomation() {
    const rules = automation && typeof automation.defaultRules === 'function' ? automation.defaultRules() : [];
    return {
      enabled: false,
      autoPostHighConfidence: true,
      captureAllApps: false,
      packageAccounts: defaultPackageAccounts(),
      rules: rules,
      lastSyncAt: null,
      queueDropped: 0,
    };
  }

  function defaultSettings() {
    return {
      version: 2,
      theme: 'auto',
      uiStyle: DEFAULT_UI_STYLE,
      startOfWeek: 1,
      statsMode: 'month',
      categories: defaultCategories(),
      budgets: { totalCents: null, byCategory: {} },
      accounts: defaultAccounts(),
      automation: defaultAutomation(),
    };
  }

  function sanitizeAccount(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.id !== 'string' || !raw.id) return null;
    if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
    const out = {
      id: raw.id.slice(0, 64),
      name: clipText(raw.name.trim(), 12),
      icon: typeof raw.icon === 'string' && raw.icon ? clipText(raw.icon, 8) : '💳',
      color: /^#[0-9a-fA-F]{6}$/.test(raw.color || '') ? raw.color : '#94a3b8',
      builtin: !!raw.builtin,
    };
    const tail = String(raw.cardTail || '').replace(/\D/g, '');
    if (tail.length === 4) out.cardTail = tail;
    return out;
  }

  /** 按 Unicode 码点截断，避免把 emoji 或代理对切坏 */
  function clipText(value, max) {
    return Array.from(String(value === null || value === undefined ? '' : value))
      .slice(0, max)
      .join('');
  }

  function sanitizeCategory(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.id !== 'string' || !raw.id) return null;
    if (raw.type !== 'expense' && raw.type !== 'income') return null;
    if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
    return {
      id: raw.id.slice(0, 64),
      name: clipText(raw.name.trim(), 12),
      icon: typeof raw.icon === 'string' && raw.icon ? clipText(raw.icon, 8) : '🏷️',
      color: /^#[0-9a-fA-F]{6}$/.test(raw.color || '') ? raw.color : '#94a3b8',
      type: raw.type,
      builtin: !!raw.builtin,
    };
  }

  function sanitizeAutomation(raw) {
    const out = defaultAutomation();
    if (!raw || typeof raw !== 'object') return out;
    out.enabled = !!raw.enabled;
    out.autoPostHighConfidence = raw.autoPostHighConfidence !== false;
    out.captureAllApps = !!raw.captureAllApps;
    if (raw.packageAccounts && typeof raw.packageAccounts === 'object') {
      Object.keys(raw.packageAccounts).forEach(function (key) {
        const value = raw.packageAccounts[key];
        if (typeof key === 'string' && typeof value === 'string' && value) {
          out.packageAccounts[key.slice(0, 200)] = value.slice(0, 64);
        }
      });
    }
    if (Array.isArray(raw.rules)) {
      const seen = new Set();
      out.rules = [];
      raw.rules.forEach(function (rule) {
        if (!rule || typeof rule !== 'object') return;
        const match = clipText(String(rule.match || '').trim(), 30);
        const categoryId = String(rule.categoryId || '').slice(0, 64);
        if (!match || !categoryId) return;
        const id = String(rule.id || 'r_' + match).slice(0, 64);
        if (seen.has(id)) return;
        seen.add(id);
        out.rules.push({ id: id, match: match, categoryId: categoryId });
      });
    }
    out.lastSyncAt = typeof raw.lastSyncAt === 'string' && !Number.isNaN(Date.parse(raw.lastSyncAt)) ? raw.lastSyncAt : null;
    out.queueDropped = Number.isInteger(raw.queueDropped) && raw.queueDropped > 0 ? raw.queueDropped : 0;
    return out;
  }

  function sanitizePending(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const parsed = raw.parsed && typeof raw.parsed === 'object' ? raw.parsed : null;
    if (!parsed) return null;
    const type = parsed.type === 'income' || parsed.type === 'transfer' ? parsed.type : parsed.type === 'expense' ? 'expense' : null;
    if (!type) return null;
    const amountCents = Number(parsed.amountCents);
    if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > core.MAX_AMOUNT_CENTS) return null;
    if (!core.isValidDateStr(parsed.date)) return null;
    const date = parsed.date;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : core.uid();
    const captureId = typeof raw.captureId === 'string' ? raw.captureId.slice(0, 200) : '';
    const createdAt = typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString();
    const warnings = Array.isArray(parsed.warnings)
      ? parsed.warnings.filter(function (w) { return typeof w === 'string'; }).slice(0, 10)
      : [];
    return {
      id: id,
      captureId: captureId,
      status: 'pending',
      packageName: typeof raw.packageName === 'string' ? raw.packageName.slice(0, 200) : '',
      appName: typeof raw.appName === 'string' ? raw.appName.slice(0, 80) : '通知',
      title: typeof raw.title === 'string' ? clipText(raw.title, 100) : '',
      text: typeof raw.text === 'string' ? clipText(raw.text, 500) : '',
      postedAt: Number.isFinite(Number(raw.postedAt)) && Number(raw.postedAt) > 0 ? Number(raw.postedAt) : null,
      parsed: {
        type: type,
        amountCents: amountCents,
        merchant: typeof parsed.merchant === 'string' ? clipText(parsed.merchant, 60) : '',
        date: date,
        accountId: typeof parsed.accountId === 'string' && parsed.accountId ? parsed.accountId.slice(0, 64) : null,
        fromAccountId: typeof parsed.fromAccountId === 'string' && parsed.fromAccountId ? parsed.fromAccountId.slice(0, 64) : null,
        toAccountId: typeof parsed.toAccountId === 'string' && parsed.toAccountId ? parsed.toAccountId.slice(0, 64) : null,
        categoryId: typeof parsed.categoryId === 'string' && parsed.categoryId ? parsed.categoryId.slice(0, 64) : 'other',
        confidence: Number.isFinite(Number(parsed.confidence)) ? Math.max(0, Math.min(1, Number(parsed.confidence))) : 0,
        transfer: !!parsed.transfer,
        refund: !!parsed.refund,
        time: typeof parsed.time === 'string' && core.isValidTimeStr(parsed.time) ? parsed.time : '',
        warnings: warnings,
        notificationKey: typeof parsed.notificationKey === 'string' ? parsed.notificationKey.slice(0, 200) : '',
        dedupeKey: typeof parsed.dedupeKey === 'string' ? parsed.dedupeKey.slice(0, 200) : '',
      },
      createdAt: createdAt,
    };
  }

  function sanitizePendingList(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    rawList.forEach(function (raw) {
      const clean = sanitizePending(raw);
      if (!clean || seen.has(clean.id)) return;
      seen.add(clean.id);
      out.push(clean);
    });
    return out;
  }

  function sanitizeSettings(raw) {
    const out = defaultSettings();
    if (!raw || typeof raw !== 'object') return out;

    if (raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'auto') out.theme = raw.theme;
    // 旧数据没有 uiStyle 时自动补默认（轻卡通手账），升级后外观保持不变
    if (UI_STYLE_IDS.indexOf(raw.uiStyle) !== -1) out.uiStyle = raw.uiStyle;
    if (raw.statsMode === 'year' || raw.statsMode === 'month') out.statsMode = raw.statsMode;
    if (Number.isInteger(raw.startOfWeek) && raw.startOfWeek >= 0 && raw.startOfWeek <= 6) {
      out.startOfWeek = raw.startOfWeek;
    }

    if (Array.isArray(raw.categories)) {
      const seen = new Set();
      const cats = [];
      raw.categories.forEach(function (c) {
        const clean = sanitizeCategory(c);
        if (!clean || seen.has(clean.id)) return;
        seen.add(clean.id);
        cats.push(clean);
      });
      if (!cats.some(function (c) { return c.type === 'expense'; })) {
        const other = defaultCategories().filter(function (c) { return c.type === 'expense'; });
        if (other.length) cats.push(other[other.length - 1]);
      }
      if (!cats.some(function (c) { return c.type === 'income'; })) {
        const other = defaultCategories().filter(function (c) { return c.type === 'income'; });
        if (other.length) cats.push(other[other.length - 1]);
      }
      out.categories = cats;
    }

    const budgets = raw.budgets;
    if (budgets && typeof budgets === 'object') {
      out.budgets = {
        totalCents: core.toBudgetCents(budgets.totalCents),
        byCategory: {},
      };
      if (budgets.byCategory && typeof budgets.byCategory === 'object') {
        Object.keys(budgets.byCategory).forEach(function (key) {
          const n = core.toBudgetCents(budgets.byCategory[key]);
          if (n !== null) out.budgets.byCategory[key] = n;
        });
      }
    }

    if (Array.isArray(raw.accounts)) {
      const seen = new Set();
      const accounts = [];
      raw.accounts.forEach(function (a) {
        const clean = sanitizeAccount(a);
        if (!clean || seen.has(clean.id)) return;
        seen.add(clean.id);
        accounts.push(clean);
      });
      out.accounts = accounts.length ? accounts : defaultAccounts();
    }

    out.automation = sanitizeAutomation(raw.automation);
    if (!out.accounts.length) out.accounts = defaultAccounts();
    return out;
  }

  function readJSON(key) {
    if (!usable) return null;
    try {
      const raw = root.localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      state.storageError = '读取本地数据失败：' + (err && err.message ? err.message : '未知错误');
      return null;
    }
  }

  function writeJSON(key, value) {
    if (!usable) {
      state.storageOk = false;
      state.storageError = '当前浏览器禁止本地存储，数据只会保留在本次页面中，请及时导出备份。';
      return false;
    }
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
      state.storageOk = true;
      return true;
    } catch (err) {
      state.storageOk = false;
      state.storageError = '本地存储写入失败（可能空间已满）：' + (err && err.message ? err.message : '');
      return false;
    }
  }

  function normalizeEntryList(rawEntries) {
    const entries = [];
    if (Array.isArray(rawEntries)) {
      rawEntries.forEach(function (raw) {
        const entry = core.normalizeEntry(raw);
        if (entry) entries.push(entry);
      });
    }
    return core.sortEntries(entries);
  }

  async function init() {
    if (useFileStorage) {
      let raw = null;
      let loadFailed = false;
      try {
        raw = await nativeLoad();
      } catch (err) {
        loadFailed = true;
        state.storageOk = false;
        state.storageError = '读取应用数据失败：' + (err && err.message ? err.message : err);
      }
      let parsed = null;
      if (raw) {
        try {
          parsed = JSON.parse(raw);
        } catch (err) {
          state.storageError = '应用数据文件无法解析，已使用空账目启动。';
        }
      }
      state.settings = sanitizeSettings(parsed ? parsed.settings : null);
      state.entries = normalizeEntryList(parsed ? parsed.entries : []);
      state.pending = sanitizePendingList(parsed ? parsed.pending : []);
      invalidateMonths();
      if (raw && parsed) {
        // 旧版数据文件在内存中完成迁移后立即写回 v2，避免下次启动重复迁移
        const needsMigration =
          parsed.version !== 2 ||
          !Array.isArray(parsed.pending) ||
          !parsed.settings ||
          parsed.settings.version !== 2;
        if (needsMigration) persist();
      }
      if (!raw && !loadFailed) {
        // 首次使用文件存储时，尝试从旧版本的 localStorage 迁移
        let legacyEntries = null;
        let legacySettings = null;
        let legacyPending = null;
        try {
          legacyEntries = readJSON(KEYS.entries);
          legacySettings = readJSON(KEYS.settings);
          legacyPending = readJSON(KEYS.pending);
        } catch (err) {
          /* 忽略 */
        }
        if (legacyEntries || legacySettings || legacyPending) {
          state.settings = sanitizeSettings(legacySettings);
          state.entries = normalizeEntryList(legacyEntries);
          state.pending = sanitizePendingList(legacyPending);
          invalidateMonths();
        }
        persist();
      }
      return;
    }

    const rawSettings = readJSON(KEYS.settings);
    const rawEntries = readJSON(KEYS.entries);
    const rawPending = readJSON(KEYS.pending);
    state.settings = sanitizeSettings(rawSettings);
    state.entries = normalizeEntryList(rawEntries);
    state.pending = sanitizePendingList(rawPending);
    invalidateMonths();
    persist();
  }

  let fileSaving = false;
  let fileDirty = false;

  function persistFile() {
    if (fileSaving) {
      fileDirty = true;
      return true;
    }
    fileSaving = true;
    const payload = JSON.stringify({ version: 2, entries: state.entries, pending: state.pending, settings: state.settings });
    nativeSave(payload)
      .then(function () {
        state.storageOk = true;
        fileSaving = false;
        if (fileDirty) {
          fileDirty = false;
          persistFile();
        }
      })
      .catch(function (err) {
        state.storageOk = false;
        state.storageError = '保存应用数据失败：' + (err && err.message ? err.message : err);
        fileSaving = false;
        fileDirty = false;
      });
    return true;
  }

  function persist() {
    if (useFileStorage) return persistFile();
    const okEntries = writeJSON(KEYS.entries, state.entries);
    const okSettings = writeJSON(KEYS.settings, state.settings);
    const okPending = writeJSON(KEYS.pending, state.pending);
    return okEntries && okSettings && okPending;
  }

  function getMonthEntries(month) {
    if (!monthCache) {
      monthCache = new Map();
      state.entries.forEach(function (entry) {
        const key = core.monthOf(entry.date);
        let bucket = monthCache.get(key);
        if (!bucket) {
          bucket = [];
          monthCache.set(key, bucket);
        }
        bucket.push(entry);
      });
    }
    return monthCache.get(month) || EMPTY_MONTH;
  }

  function getPending() {
    return state.pending;
  }

  function addPending(item) {
    const clean = sanitizePending(item);
    if (!clean) return null;
    state.pending.unshift(clean);
    persist();
    return clean;
  }

  function addPendingMany(items) {
    if (!Array.isArray(items) || !items.length) return 0;
    const clean = [];
    items.forEach(function (raw) {
      const item = sanitizePending(raw);
      if (item) clean.push(item);
    });
    if (!clean.length) return 0;
    state.pending = clean.concat(state.pending);
    persist();
    return clean.length;
  }

  function updatePending(id, patch) {
    const pending = state.pending.find(function (p) {
      return p.id === id;
    });
    if (!pending) return null;
    const parsed = Object.assign({}, pending.parsed, patch || {});
    const rebuilt = sanitizePending({
      id: pending.id,
      captureId: pending.captureId,
      packageName: pending.packageName,
      appName: pending.appName,
      title: pending.title,
      text: pending.text,
      postedAt: pending.postedAt,
      createdAt: pending.createdAt,
      parsed: parsed,
    });
    if (!rebuilt) return null;
    const index = state.pending.indexOf(pending);
    state.pending[index] = rebuilt;
    persist();
    return rebuilt;
  }

  function removePending(id) {
    const index = state.pending.findIndex(function (p) {
      return p.id === id;
    });
    if (index === -1) return false;
    state.pending.splice(index, 1);
    persist();
    return true;
  }

  function clearPending() {
    state.pending = [];
    persist();
  }

  function approvePending(id, patch) {
    const pending = state.pending.find(function (p) {
      return p.id === id;
    });
    if (!pending) return null;
    const parsed = Object.assign({}, pending.parsed, patch || {});
    const accountIds = state.settings.accounts.map(function (a) { return a.id; });
    const fallbackAccount = accountIds.indexOf('cash') !== -1 ? 'cash' : accountIds[0];
    let entry = null;
    if (parsed.type === 'transfer') {
      const from = accountIds.indexOf(parsed.fromAccountId) !== -1 ? parsed.fromAccountId : fallbackAccount;
      const to = accountIds.indexOf(parsed.toAccountId) !== -1 ? parsed.toAccountId : null;
      if (!from || !to || from === to) return null;
      entry = addTransfer({
        amountCents: parsed.amountCents,
        date: parsed.date,
        time: parsed.time,
        note: parsed.merchant || pending.title || '账户间转账',
        fromAccountId: from,
        toAccountId: to,
        source: { kind: 'notification', packageName: pending.packageName, appName: pending.appName, captureId: pending.captureId, confidence: parsed.confidence },
        dedupeKey: parsed.dedupeKey,
      });
    } else {
      const category = state.settings.categories.find(function (c) {
        return c.id === parsed.categoryId && c.type === parsed.type;
      });
      const categoryId = category
        ? category.id
        : (state.settings.categories.find(function (c) { return c.type === parsed.type; }) || {}).id || (parsed.type === 'income' ? 'other-income' : 'other');
      const accountId = accountIds.indexOf(parsed.accountId) !== -1 ? parsed.accountId : fallbackAccount;
      entry = addEntry({
        type: parsed.type,
        amountCents: parsed.amountCents,
        categoryId: categoryId,
        accountId: accountId,
        date: parsed.date,
        time: parsed.time,
        note: parsed.merchant || pending.title || pending.text.slice(0, 100),
        source: { kind: 'notification', packageName: pending.packageName, appName: pending.appName, captureId: pending.captureId, confidence: parsed.confidence },
        dedupeKey: parsed.dedupeKey,
      });
    }
    if (!entry) return null;
    state.pending = state.pending.filter(function (p) {
      return p.id !== id;
    });
    persist();
    return entry;
  }

  function addTransfer(data) {
    if (!data || data.fromAccountId === data.toAccountId) return null;
    const accountIds = state.settings.accounts.map(function (a) { return a.id; });
    if (accountIds.indexOf(data.fromAccountId) === -1 || accountIds.indexOf(data.toAccountId) === -1) return null;
    const now = new Date().toISOString();
    const entry = core.normalizeEntry({
      id: core.uid(),
      type: 'transfer',
      amountCents: data.amountCents,
      date: data.date,
      time: data.time,
      note: data.note,
      accountId: data.fromAccountId,
      fromAccountId: data.fromAccountId,
      toAccountId: data.toAccountId,
      categoryId: 'transfer',
      source: data.source,
      dedupeKey: data.dedupeKey,
      createdAt: now,
      updatedAt: now,
    });
    if (!entry) return null;
    state.entries.push(entry);
    state.entries = core.sortEntries(state.entries);
    invalidateMonths();
    persist();
    return entry;
  }

  function getAccounts() {
    return state.settings.accounts;
  }

  function accountUsage(accountId) {
    let count = 0;
    state.entries.forEach(function (e) {
      if (e.accountId === accountId || e.fromAccountId === accountId || e.toAccountId === accountId) count += 1;
    });
    state.pending.forEach(function (p) {
      if (p.parsed && p.parsed.accountId === accountId) count += 1;
    });
    return count;
  }

  function addAccount(data) {
    const clean = sanitizeAccount({
      id: 'c_' + core.uid().slice(0, 8),
      name: data.name,
      icon: data.icon,
      color: data.color,
      cardTail: data.cardTail,
      builtin: false,
    });
    if (!clean) return null;
    if (state.settings.accounts.some(function (a) {
      return a.name === clean.name;
    })) {
      return null;
    }
    state.settings.accounts.push(clean);
    persist();
    return clean;
  }

  function updateAccount(id, patch) {
    const account = state.settings.accounts.find(function (a) {
      return a.id === id;
    });
    if (!account) return null;
    const merged = sanitizeAccount(Object.assign({}, account, patch));
    if (!merged) return null;
    const conflict = state.settings.accounts.some(function (a) {
      return a.id !== id && a.name === merged.name;
    });
    if (conflict) return null;
    if (merged.cardTail) account.cardTail = merged.cardTail;
    else delete account.cardTail;
    account.name = merged.name;
    account.icon = merged.icon;
    account.color = merged.color;
    persist();
    return account;
  }

  function deleteAccount(id) {
    const accounts = state.settings.accounts;
    if (accounts.length <= 1) return { ok: false, error: '至少保留一个账户' };
    const account = accounts.find(function (a) {
      return a.id === id;
    });
    if (!account) return { ok: false, error: '账户不存在' };
    const count = accountUsage(id);
    if (count > 0) return { ok: false, count: count };
    state.settings.accounts = accounts.filter(function (a) {
      return a.id !== id;
    });
    Object.keys(state.settings.automation.packageAccounts).forEach(function (pkg) {
      if (state.settings.automation.packageAccounts[pkg] === id) {
        delete state.settings.automation.packageAccounts[pkg];
      }
    });
    persist();
    return { ok: true };
  }

  function getAutomation() {
    return state.settings.automation;
  }

  function updateAutomation(patch) {
    const merged = Object.assign({}, state.settings.automation, patch || {});
    state.settings.automation = sanitizeAutomation(merged);
    persist();
    return state.settings.automation;
  }

  function addMerchantRule(match, categoryId) {
    const text = clipText(String(match || '').trim(), 30);
    if (!text || !categoryId) return null;
    if (state.settings.categories.some(function (c) { return c.id === categoryId; }) === false) return null;
    const exists = state.settings.automation.rules.some(function (r) {
      return r.match === text && r.categoryId === categoryId;
    });
    if (exists) return null;
    const rule = { id: 'r_' + core.uid().slice(0, 8), match: text, categoryId: categoryId };
    state.settings.automation.rules.push(rule);
    persist();
    return rule;
  }

  function getEntries() {
    return state.entries;
  }

  function getSettings() {
    return state.settings;
  }

  function save() {
    return persist();
  }

  function getStorageStatus() {
    let bytes = 0;
    try {
      const text = JSON.stringify({ entries: state.entries, pending: state.pending, settings: state.settings });
      bytes = typeof root.Blob === 'function' ? new root.Blob([text]).size : text.length;
    } catch (err) {
      bytes = 0;
    }
    return {
      ok: state.storageOk && (useFileStorage || usable),
      usable: useFileStorage || usable,
      mode: useFileStorage ? 'file' : 'local',
      error: state.storageError,
      bytes: bytes,
    };
  }

  /* ---------------- 账目 ---------------- */

  function touch(entry) {
    entry.updatedAt = new Date().toISOString();
    return entry;
  }

  function addEntry(data) {
    const now = new Date().toISOString();
    const entry = core.normalizeEntry({
      id: core.uid(),
      type: data.type === core.INCOME ? core.INCOME : core.EXPENSE,
      amountCents: Math.round(Number(data.amountCents) || 0),
      categoryId: data.categoryId || 'other',
      accountId: data.accountId || 'cash',
      date: data.date,
      time: data.time,
      note: typeof data.note === 'string' ? clipText(data.note, 100) : '',
      source: data.source,
      dedupeKey: data.dedupeKey,
      createdAt: now,
      updatedAt: now,
    });
    if (!entry) return null;
    state.entries.push(entry);
    state.entries = core.sortEntries(state.entries);
    invalidateMonths();
    persist();
    return entry;
  }

  function addMany(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    const clean = [];
    list.forEach(function (raw) {
      const entry = core.normalizeEntry(raw);
      if (entry) clean.push(entry);
    });
    state.entries = core.sortEntries(state.entries.concat(clean));
    invalidateMonths();
    persist();
    return clean.length;
  }

  function updateEntry(id, patch) {
    const entry = state.entries.find(function (e) {
      return e.id === id;
    });
    if (!entry) return null;
    if (patch.type === core.EXPENSE || patch.type === core.INCOME) entry.type = patch.type;
    if (Number.isInteger(patch.amountCents) && patch.amountCents > 0) entry.amountCents = patch.amountCents;
    if (typeof patch.categoryId === 'string' && patch.categoryId) entry.categoryId = patch.categoryId;
    if (typeof patch.accountId === 'string' && patch.accountId) entry.accountId = patch.accountId;
    if (entry.type === 'transfer') {
      if (typeof patch.fromAccountId === 'string' && patch.fromAccountId) entry.fromAccountId = patch.fromAccountId;
      if (typeof patch.toAccountId === 'string' && patch.toAccountId) entry.toAccountId = patch.toAccountId;
    }
    if (core.isValidDateStr(patch.date)) entry.date = patch.date;
    if (typeof patch.time === 'string') {
      if (core.isValidTimeStr(patch.time)) entry.time = patch.time;
      else if (!patch.time) delete entry.time;
    }
    if (typeof patch.note === 'string') entry.note = clipText(patch.note, 100);
    touch(entry);
    state.entries = core.sortEntries(state.entries);
    invalidateMonths();
    persist();
    return entry;
  }

  function removeEntry(id) {
    const idx = state.entries.findIndex(function (e) {
      return e.id === id;
    });
    if (idx === -1) return null;
    const removed = state.entries[idx];
    state.entries.splice(idx, 1);
    invalidateMonths();
    persist();
    return removed;
  }

  function restoreEntry(entry) {
    if (!entry) return;
    if (!state.entries.some(function (e) { return e.id === entry.id; })) {
      state.entries.push(entry);
      state.entries = core.sortEntries(state.entries);
      invalidateMonths();
      persist();
    }
  }

  function getEntry(id) {
    return state.entries.find(function (e) {
      return e.id === id;
    }) || null;
  }

  /* ---------------- 分类 ---------------- */

  function entriesUsingCategory(id) {
    return state.entries.filter(function (e) {
      return e.categoryId === id;
    });
  }

  function addCategory(data) {
    const cat = {
      id: 'c_' + core.uid().slice(0, 8),
      name: clipText(String(data.name || '').trim(), 12),
      icon: clipText(String(data.icon || '🏷️'), 8),
      color: /^#[0-9a-fA-F]{6}$/.test(data.color || '') ? data.color : '#94a3b8',
      type: data.type === core.INCOME ? core.INCOME : core.EXPENSE,
      builtin: false,
    };
    state.settings.categories.push(cat);
    persist();
    return cat;
  }

  function updateCategory(id, patch) {
    const cat = state.settings.categories.find(function (c) {
      return c.id === id;
    });
    if (!cat) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) cat.name = clipText(patch.name.trim(), 12);
    if (typeof patch.icon === 'string' && patch.icon) cat.icon = clipText(patch.icon, 8);
    if (typeof patch.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.color)) cat.color = patch.color;
    persist();
    return cat;
  }

  /**
   * 删除分类；若仍有账目引用，必须提供同类型的迁移目标。
   * @returns {{ok:true,migrated:number}|{ok:false,count?:number,error?:string}}
   */
  function deleteCategory(id, migrateToId) {
    const cat = state.settings.categories.find(function (c) {
      return c.id === id;
    });
    if (!cat) return { ok: false, error: '分类不存在' };
    const sameType = state.settings.categories.filter(function (c) {
      return c.type === cat.type;
    });
    if (sameType.length <= 1) return { ok: false, error: '每种类型至少保留一个分类' };
    const used = entriesUsingCategory(id);
    if (used.length > 0) {
      if (!migrateToId) return { ok: false, count: used.length };
      const target = sameType.find(function (c) {
        return c.id === migrateToId;
      });
      if (!target || target.id === id) return { ok: false, error: '迁移目标无效' };
      const now = new Date().toISOString();
      used.forEach(function (e) {
        e.categoryId = target.id;
        e.updatedAt = now;
      });
    }
    state.settings.categories = state.settings.categories.filter(function (c) {
      return c.id !== id;
    });
    delete state.settings.budgets.byCategory[id];
    persist();
    return { ok: true, migrated: used.length };
  }

  /* ---------------- 备份 / 导入 ---------------- */

  function exportBackup() {
    return {
      app: 'dka',
      version: 2,
      exportedAt: new Date().toISOString(),
      entries: state.entries,
      pending: state.pending,
      settings: state.settings,
    };
  }

  function mergePending(current, incoming) {
    const map = new Map();
    (current || []).forEach(function (p) {
      map.set(p.id, p);
    });
    let added = 0;
    (incoming || []).forEach(function (raw) {
      const clean = sanitizePending(raw);
      if (!clean) return;
      if (!map.has(clean.id)) {
        map.set(clean.id, clean);
        added += 1;
      }
    });
    state.pending = Array.from(map.values()).sort(function (a, b) {
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
    return added;
  }

  function mergeAccountsAndAutomation(incoming) {
    if (!incoming || typeof incoming !== 'object') return;
    if (Array.isArray(incoming.accounts)) {
      incoming.accounts.forEach(function (raw) {
        const account = sanitizeAccount(raw);
        if (account && !state.settings.accounts.some(function (a) { return a.id === account.id; })) {
          state.settings.accounts.push(account);
        }
      });
    }
    if (incoming.automation && typeof incoming.automation === 'object') {
      const incomingRules = Array.isArray(incoming.automation.rules) ? incoming.automation.rules : [];
      incomingRules.forEach(function (rule) {
        if (!rule || !rule.match || !rule.categoryId) return;
        if (!state.settings.automation.rules.some(function (r) { return r.match === rule.match; })) {
          state.settings.automation.rules.push({
            id: String(rule.id || 'r_' + rule.match).slice(0, 64),
            match: clipText(rule.match, 30),
            categoryId: String(rule.categoryId).slice(0, 64),
          });
        }
      });
    }
  }

  function mergeCategories(incoming) {
    if (!incoming || !Array.isArray(incoming.categories)) return 0;
    let added = 0;
    incoming.categories.forEach(function (raw) {
      const cat = sanitizeCategory(raw);
      if (!cat) return;
      if (!state.settings.categories.some(function (c) { return c.id === cat.id; })) {
        state.settings.categories.push(cat);
        added += 1;
      }
    });
    return added;
  }

  /** @param {'merge'|'replace'} mode */
  function importBackup(payload, mode) {
    const entries = Array.isArray(payload.entries) ? payload.entries : [];
    const pending = Array.isArray(payload.pending) ? payload.pending : [];
    if (mode === 'replace') {
      state.entries = normalizeEntryList(entries);
      state.pending = sanitizePendingList(pending);
      if (payload.settings) state.settings = sanitizeSettings(payload.settings);
      invalidateMonths();
      persist();
      return {
        mode: mode,
        imported: state.entries.length,
        pending: state.pending.length,
        added: state.entries.length,
        updated: 0,
        skipped: 0,
      };
    }
    const incomingEntries = normalizeEntryList(entries);
    const merged = core.mergeEntries(state.entries, incomingEntries);
    state.entries = merged.entries;
    const pendingAdded = mergePending(state.pending, pending);
    if (payload.settings) {
      mergeCategories(payload.settings);
      mergeAccountsAndAutomation(payload.settings);
    }
    invalidateMonths();
    persist();
    return {
      mode: 'merge',
      imported: entries.length,
      pending: pendingAdded,
      added: merged.added,
      updated: merged.updated,
      skipped: merged.skipped,
    };
  }

  function clearEntries() {
    state.entries = [];
    state.pending = [];
    state.settings.budgets = { totalCents: null, byCategory: {} };
    invalidateMonths();
    persist();
  }

  /* ---------------- 示例数据 ---------------- */

  function seedSample() {
    const today = new Date();
    const base = core.currentMonth(today);
    const months = [core.addMonths(base, -2), core.addMonths(base, -1), base];
    const pattern = [
      { cat: 'home', note: '房租', cents: 320000, step: 2 },
      { cat: 'food', note: '午饭', cents: 2400, step: 3 },
      { cat: 'transport', note: '地铁', cents: 500, step: 4 },
      { cat: 'shopping', note: '超市', cents: 6800, step: 5 },
      { cat: 'food', note: '晚饭', cents: 3800, step: 6 },
      { cat: 'fun', note: '电影', cents: 4500, step: 8 },
      { cat: 'food', note: '咖啡', cents: 2200, step: 9 },
      { cat: 'home', note: '水电费', cents: 8800, step: 10 },
      { cat: 'study', note: '买书', cents: 6800, step: 12 },
      { cat: 'medical', note: '药品', cents: 3500, step: 14 },
      { cat: 'social', note: '朋友聚会', cents: 12800, step: 16 },
      { cat: 'shopping', note: '衣服', cents: 19900, step: 18 },
      { cat: 'transport', note: '打车', cents: 2600, step: 20 },
      { cat: 'food', note: '早餐', cents: 900, step: 22 },
      { cat: 'food', note: '水果', cents: 3200, step: 24 },
      { cat: 'fun', note: '周末活动', cents: 9900, step: 26 },
    ];
    const list = [];
    months.forEach(function (month, mi) {
      const maxDay = month === base ? today.getDate() : core.daysInMonth(month);
      pattern.forEach(function (p, pi) {
        const day = p.step + Math.floor(mi * 2);
        if (day > maxDay) return;
        if ((day + pi + mi) % 5 === 0) return;
        const amount = p.cents + ((day * 37 + mi * 131 + pi * 53) % 900);
        const iso = new Date().toISOString();
        list.push({
          id: core.uid(),
          type: core.EXPENSE,
          amountCents: amount,
          categoryId: p.cat,
          date: month + '-' + core.pad2(day),
          note: p.note,
          createdAt: iso,
          updatedAt: iso,
        });
      });
      if (maxDay >= 5) {
        const iso = new Date().toISOString();
        list.push({
          id: core.uid(),
          type: core.INCOME,
          amountCents: 1500000 + mi * 10000,
          categoryId: 'salary',
          date: month + '-05',
          note: '工资',
          createdAt: iso,
          updatedAt: iso,
        });
      }
      if (maxDay >= 20 && mi !== 1) {
        const iso = new Date().toISOString();
        list.push({
          id: core.uid(),
          type: core.INCOME,
          amountCents: 300000,
          categoryId: 'parttime',
          date: month + '-20',
          note: '兼职',
          createdAt: iso,
          updatedAt: iso,
        });
      }
    });
    const normalized = list
      .map(function (e) {
        return core.normalizeEntry(Object.assign({}, e, { accountId: 'cash', source: { kind: 'manual' } }));
      })
      .filter(Boolean);
    state.entries = core.sortEntries(state.entries.concat(normalized));
    invalidateMonths();
    persist();
    return normalized.length;
  }

  function setTheme(theme) {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'auto') return;
    state.settings.theme = theme;
    persist();
  }

  function setUiStyle(style) {
    if (UI_STYLE_IDS.indexOf(style) === -1) return;
    state.settings.uiStyle = style;
    persist();
  }

  function setStatsMode(mode) {
    if (mode !== 'month' && mode !== 'year') return;
    state.settings.statsMode = mode;
    persist();
  }

  root.DKA.store = {
    init: init,
    getEntries: getEntries,
    getMonthEntries: getMonthEntries,
    getPending: getPending,
    getSettings: getSettings,
    getAccounts: getAccounts,
    getAutomation: getAutomation,
    save: save,
    getStorageStatus: getStorageStatus,
    addEntry: addEntry,
    addMany: addMany,
    addTransfer: addTransfer,
    addPending: addPending,
    addPendingMany: addPendingMany,
    updatePending: updatePending,
    removePending: removePending,
    clearPending: clearPending,
    approvePending: approvePending,
    accountUsage: accountUsage,
    addAccount: addAccount,
    updateAccount: updateAccount,
    deleteAccount: deleteAccount,
    updateAutomation: updateAutomation,
    addMerchantRule: addMerchantRule,
    updateEntry: updateEntry,
    removeEntry: removeEntry,
    restoreEntry: restoreEntry,
    getEntry: getEntry,
    entriesUsingCategory: entriesUsingCategory,
    addCategory: addCategory,
    updateCategory: updateCategory,
    deleteCategory: deleteCategory,
    exportBackup: exportBackup,
    importBackup: importBackup,
    clearEntries: clearEntries,
    seedSample: seedSample,
    setTheme: setTheme,
    setUiStyle: setUiStyle,
    setStatsMode: setStatsMode,
    sanitizeSettings: sanitizeSettings,
    uiStyles: UI_STYLES,
    uiStyleIds: UI_STYLE_IDS,
    defaultUiStyle: DEFAULT_UI_STYLE,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
