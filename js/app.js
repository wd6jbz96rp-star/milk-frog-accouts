/* 奶娃记账 · 应用层：路由、交互、导入导出 */
(function () {
  'use strict';

  const DKA = window.DKA;
  const core = DKA.core;
  const automation = DKA.automation;
  const store = DKA.store;
  const views = DKA.views;

  const ROUTES = ['list', 'add', 'calendar', 'stats', 'settings', 'review'];
  const tauriApi = (function () {
    try {
      return window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function'
        ? window.__TAURI__.core
        : null;
    } catch (err) {
      return null;
    }
  })();
  const isTauri = !!tauriApi;
  const isNative = !!(isTauri || window.DesktopBridge || window.AndroidBridge);
  const isAndroid = !!(window.AndroidBridge && window.AndroidBridge.saveTextFile);
  const ROUTE_TITLES = {
    list: '明细',
    add: '记账',
    calendar: '日历',
    stats: '统计',
    settings: '设置',
    review: '待确认',
  };

  const state = {
    route: 'list',
    listView: 'day',
    month: core.currentMonth(),
    year: core.currentMonth().slice(0, 4),
    statsType: 'expense',
    filters: { type: 'all', category: 'all', keyword: '' },
    selectedDate: core.todayStr(),
    editingId: null,
    form: {
      type: 'expense',
      categoryId: null,
      accountId: null,
      date: core.todayStr(),
      amount: '',
      note: '',
    },
    returnTo: 'list',
    lastDeleted: null,
    undoTimer: null,
    toastTimer: null,
    focusSearch: false,
    searchCaret: 0,
    searchTimer: null,
    focusAmount: false,
    pendingImport: null,
    pendingWechatImport: null,
    pickerMonth: null,
    dateSwipe: null,
    suppressDayPickerUntil: 0,
    testParsed: null,
    notificationLog: [],
    enableAfterPermission: false,
    notificationAccess: null,
    captureStatus: null,
    syncing: false,
    syncTimer: null,
  };

  function $(selector) {
    return document.querySelector(selector);
  }

  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const name = raw.split('?')[0];
    return ROUTES.indexOf(name) !== -1 ? name : 'list';
  }

  function buildContext() {
    const settings = store.getSettings();
    const entries = store.getEntries();
    const catById = {};
    settings.categories.forEach(function (c) {
      catById[c.id] = c;
    });
    const accountById = {};
    settings.accounts.forEach(function (a) {
      accountById[a.id] = a;
    });
    return {
      entries: entries,
      monthEntries: store.getMonthEntries(state.month),
      pending: store.getPending(),
      pendingCount: store.getPending().length,
      notificationLog: state.notificationLog,
      settings: settings,
      catById: catById,
      accountById: accountById,
      automation: settings.automation,
      notificationAccess: state.notificationAccess,
      captureStatus: state.captureStatus,
      month: state.month,
      today: core.todayStr(),
      filters: state.filters,
      listView: state.listView,
      selectedDate: state.selectedDate,
      year: state.year,
      statsMode: settings.statsMode || 'month',
      statsType: state.statsType,
      form: state.form,
      editingEntry: state.editingId ? store.getEntry(state.editingId) : null,
      storage: store.getStorageStatus(),
      native: isNative,
      android: isAndroid,
    };
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (state.searchTimer) {
      clearTimeout(state.searchTimer);
      state.searchTimer = null;
    }
    const ctx = buildContext();
    let html = '';
    if (state.route === 'add') html = views.renderAdd(ctx);
    else if (state.route === 'calendar') html = views.renderCalendar(ctx);
    else if (state.route === 'stats') html = views.renderStats(ctx);
    else if (state.route === 'settings') html = views.renderSettings(ctx);
    else if (state.route === 'review') html = views.renderReview(ctx);
    else html = views.renderList(ctx);

    $('#view').innerHTML = html;
    updateNav();
    applyUiStyle(ctx.settings.uiStyle);
    applyTheme(ctx.settings.theme);
    document.title = ROUTE_TITLES[state.route] + ' · 奶娃记账';

    if (state.focusSearch) {
      const input = $('#searchInput');
      if (input) {
        input.focus();
        const pos = Math.min(state.searchCaret, input.value.length);
        input.setSelectionRange(pos, pos);
      }
      state.focusSearch = false;
    }
    if (state.focusAmount) {
      const amount = $('#amountInput');
      if (amount) {
        amount.focus();
        amount.select();
      }
      state.focusAmount = false;
    }
  }

  function updateNav() {
    document.querySelectorAll('[data-nav]').forEach(function (el) {
      const active =
        el.getAttribute('data-nav') === state.route ||
        (state.route === 'review' && el.getAttribute('data-nav') === 'list') ||
        false;
      el.classList.toggle('active', active);
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    const count = store.getPending().length;
    document.querySelectorAll('[data-pending-badge]').forEach(function (badge) {
      if (count > 0) {
        badge.hidden = false;
        badge.textContent = count > 99 ? '99+' : String(count);
      } else {
        badge.hidden = true;
        badge.textContent = '';
      }
    });
  }

  function effectiveDark(theme) {
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  // 状态栏 / 浏览器地址栏颜色按风格给，避免深色风格配珊瑚色状态栏
  const STYLE_THEME_COLORS = {
    'cartoon-journal': { light: '#e8795a', dark: '#211c18' },
    'natural-organic': { light: '#5c4033', dark: '#221d18' },
    'macos-vibrancy': { light: '#f5f5f7', dark: '#1c1c1e' },
    'zen-garden': { light: '#f5f3ee', dark: '#252823' },
    'hand-drawn-doodle': { light: '#fffef5', dark: '#201f1b' },
  };

  function updateThemeColor(theme, style) {
    const dark = effectiveDark(theme);
    const palette = STYLE_THEME_COLORS[style] || STYLE_THEME_COLORS['cartoon-journal'];
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? palette.dark : palette.light);
  }

  function applyUiStyle(style) {
    const ids = store.uiStyleIds || [];
    const value = ids.indexOf(style) !== -1 ? style : store.defaultUiStyle || 'cartoon-journal';
    document.documentElement.setAttribute('data-style', value);
    updateThemeColor(store.getSettings().theme, value);
  }

  function applyTheme(theme) {
    const value = theme || 'auto';
    document.documentElement.setAttribute('data-theme', value);
    const dark = effectiveDark(value);
    document.querySelectorAll('[data-act="toggle-theme"]').forEach(function (btn) {
      btn.textContent = dark ? '☀️' : '🌙';
      btn.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题');
    });
    updateThemeColor(value, document.documentElement.getAttribute('data-style'));
    if (window.AndroidBridge && typeof window.AndroidBridge.setDarkMode === 'function') {
      try {
        window.AndroidBridge.setDarkMode(dark);
      } catch (err) {
        /* 原生桥不可用时忽略 */
      }
    }
  }

  function toggleTheme() {
    const theme = store.getSettings().theme;
    store.setTheme(effectiveDark(theme) ? 'light' : 'dark');
    render();
  }

  /* ---------------- 导航 ---------------- */

  function go(route) {
    const target = '#/' + route;
    if (location.hash === target) {
      state.route = route;
      render();
      window.scrollTo(0, 0);
    } else {
      location.hash = target;
    }
  }

  function handleRouteChange() {
    const next = parseRoute();
    if (next === state.route) return;
    const prev = state.route;
    state.route = next;
    if (next === 'add') {
      if (!state.editingId) {
        resetForm({ date: prev === 'calendar' ? state.selectedDate : core.todayStr() });
      }
      state.focusAmount = true;
    } else {
      state.editingId = null;
    }
    state.focusSearch = false;
    render();
    window.scrollTo(0, 0);
  }

  /* ---------------- 表单 ---------------- */

  function firstCategoryOf(type) {
    const cats = store.getSettings().categories.filter(function (c) {
      return c.type === type;
    });
    return cats.length ? cats[0].id : null;
  }

  function defaultAccountId() {
    const accounts = store.getSettings().accounts;
    if (!accounts.length) return null;
    const cash = accounts.find(function (a) {
      return a.id === 'cash';
    });
    return cash ? cash.id : accounts[0].id;
  }

  function resetForm(opts) {
    const o = opts || {};
    const type = o.type === 'income' ? 'income' : 'expense';
    state.form = {
      type: type,
      categoryId: firstCategoryOf(type),
      accountId: o.accountId || defaultAccountId(),
      date: o.date || core.todayStr(),
      time: core.nowTimeStr(),
      amount: '',
      note: '',
    };
  }

  function captureForm() {
    const amount = $('#amountInput');
    const note = $('#noteInput');
    const date = $('#dateInput');
    const time = $('#timeInput');
    if (amount) state.form.amount = amount.value;
    if (note) state.form.note = note.value;
    if (date && date.value) state.form.date = date.value;
    if (time) state.form.time = time.value;
    const account = $('#accountInput');
    if (account && account.value) state.form.accountId = account.value;
  }

  function openEdit(id) {
    const entry = store.getEntry(id);
    if (!entry) return;
    state.editingId = entry.id;
    state.form = {
      type: entry.type === core.INCOME ? core.INCOME : core.EXPENSE,
      categoryId: entry.categoryId,
      accountId: entry.accountId || defaultAccountId(),
      date: entry.date,
      time: entry.time || '',
      amount: core.centsToPlain(entry.amountCents),
      note: entry.note || '',
    };
    state.returnTo = state.route === 'add' ? 'list' : state.route;
    state.focusAmount = true;
    go('add');
  }

  function startAdd(date) {
    state.editingId = null;
    state.returnTo = state.route === 'add' ? 'list' : state.route;
    resetForm({ date: date || core.todayStr() });
    state.focusAmount = true;
    go('add');
  }

  function showFormError(form, message) {
    const err = form.querySelector('#formError');
    if (err) {
      err.textContent = message;
      err.hidden = false;
    }
    const amount = form.querySelector('#amountInput');
    if (amount) amount.focus();
  }

  function handleSave(form) {
    const amountInput = form.querySelector('#amountInput');
    const dateInput = form.querySelector('#dateInput');
    const timeInput = form.querySelector('#timeInput');
    const noteInput = form.querySelector('#noteInput');
    const accountInput = form.querySelector('#accountInput');
    const parsed = core.parseAmountToCents(amountInput ? amountInput.value : '');
    if (!parsed.ok) {
      showFormError(form, parsed.error);
      return;
    }
    const date = dateInput ? dateInput.value : '';
    if (!core.isValidDateStr(date)) {
      showFormError(form, '请选择有效日期');
      return;
    }
    if (!state.form.categoryId) {
      showFormError(form, '请选择一个分类');
      return;
    }
    const time = timeInput ? timeInput.value : state.form.time || '';
    if (time && !core.isValidTimeStr(time)) {
      showFormError(form, '请选择有效时间');
      return;
    }
    const accountId = accountInput ? accountInput.value : state.form.accountId;
    if (!accountId) {
      showFormError(form, '请选择一个账户');
      return;
    }
    const payload = {
      type: state.form.type,
      amountCents: parsed.cents,
      categoryId: state.form.categoryId,
      accountId: accountId,
      date: date,
      time: time,
      note: (noteInput ? noteInput.value : '').trim().slice(0, 100),
    };
    const wasEditing = !!state.editingId;
    if (wasEditing) store.updateEntry(state.editingId, payload);
    else store.addEntry(payload);

    const returnTo = state.returnTo === 'calendar' ? 'calendar' : 'list';
    state.month = core.monthOf(date);
    state.year = state.month.slice(0, 4);
    state.selectedDate = date;
    state.filters = { type: 'all', category: 'all', keyword: '' };
    state.editingId = null;
    resetForm({ date: core.todayStr() });
    go(returnTo);
    toast(wasEditing ? '已保存修改' : '已记一笔 ¥' + core.formatCents(parsed.cents));
  }

  /* ---------------- 月份 / 筛选 ---------------- */

  function renderDayPicker() {
    const settings = store.getSettings();
    const today = core.todayStr();
    const selected = state.selectedDate || today;
    const month = state.pickerMonth || core.monthOf(selected);
    const cells = core.calendarCells(month, settings.startOfWeek);
    const headers = core.weekdayHeaders(settings.startOfWeek);
    openModal(
      '<div class="modal-form day-picker-modal">' +
        '<div class="day-picker-head">' +
        '<button type="button" class="icon-btn" data-act="picker-prev-month" aria-label="上个月">‹</button>' +
        '<b>' + esc(core.monthLabel(month)) + '</b>' +
        '<button type="button" class="icon-btn" data-act="picker-next-month" aria-label="下个月">›</button>' +
        '</div>' +
        '<div class="day-picker-week">' + headers.map(function (h) { return '<span>' + esc(h) + '</span>'; }).join('') + '</div>' +
        '<div class="day-picker-grid">' +
        cells
          .map(function (date) {
            if (!date) return '<span aria-hidden="true"></span>';
            const classes = ['day-picker-cell'];
            if (date === today) classes.push('today');
            if (date === selected) classes.push('selected');
            return (
              '<button type="button" class="' + classes.join(' ') + '" data-act="picker-select-date" data-date="' +
              esc(date) + '">' + Number(date.slice(8, 10)) + '</button>'
            );
          })
          .join('') +
        '</div>' +
        '<div class="modal-actions">' +
        '<button type="button" class="btn ghost" data-act="picker-today">今天</button>' +
        '<button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '</div>' +
        '</div>'
    );
  }

  function openDayPicker() {
    state.pickerMonth = core.monthOf(state.selectedDate || core.todayStr());
    renderDayPicker();
  }

  function changeDay(delta) {
    state.selectedDate = core.shiftDate(state.selectedDate, delta);
    state.month = core.monthOf(state.selectedDate);
    state.year = state.month.slice(0, 4);
    render();
  }

  function setListDate(date) {
    if (!core.isValidDateStr(date)) return;
    state.selectedDate = date;
    state.month = core.monthOf(date);
    state.year = state.month.slice(0, 4);
    render();
  }

  function goToday() {
    state.selectedDate = core.todayStr();
    state.month = core.currentMonth();
    state.year = state.month.slice(0, 4);
    render();
  }

  function setListView(view) {
    state.listView = view === 'month' ? 'month' : 'day';
    if (state.listView === 'month') {
      state.month = core.monthOf(state.selectedDate);
    }
    render();
  }

  function changeMonth(delta) {
    state.month = core.addMonths(state.month, delta);
    state.year = state.month.slice(0, 4);
    if (core.monthOf(state.selectedDate) !== state.month) {
      state.selectedDate = state.month === core.currentMonth() ? core.todayStr() : state.month + '-01';
    }
    render();
  }

  function changeYear(delta) {
    const next = String(Number(state.year) + delta);
    if (!/^\d{4}$/.test(next)) return;
    state.year = next;
    if (state.month.slice(0, 4) !== next) state.month = next + '-' + state.month.slice(5);
    render();
  }

  function setStatsMode(mode) {
    if (mode !== 'month' && mode !== 'year') return;
    store.setStatsMode(mode);
    if (mode === 'year') state.year = state.month.slice(0, 4);
    else state.month = state.year + '-' + state.month.slice(5);
    render();
  }

  function setStatsType(type) {
    state.statsType = type === 'income' ? 'income' : 'expense';
    render();
  }

  function goCurrentMonth() {
    state.month = core.currentMonth();
    state.year = state.month.slice(0, 4);
    state.selectedDate = core.todayStr();
    render();
  }

  /* ---------------- Android 自动记账 ---------------- */

  function androidBridge() {
    return window.AndroidBridge && typeof window.AndroidBridge.notificationAccessEnabled === 'function'
      ? window.AndroidBridge
      : null;
  }

  function refreshNotificationStatus() {
    const bridge = androidBridge();
    if (!bridge) {
      state.notificationAccess = 'unsupported';
      state.captureStatus = null;
      return;
    }
    try {
      state.notificationAccess = !!bridge.notificationAccessEnabled();
      const raw = typeof bridge.captureStatus === 'function' ? bridge.captureStatus() : '';
      state.captureStatus = raw ? JSON.parse(raw) : null;
    } catch (err) {
      state.notificationAccess = null;
      state.captureStatus = null;
    }
  }

  function forceRebindNow() {
    const bridge = androidBridge();
    if (!bridge) {
      toast('自动记账仅在 Android 安装版可用');
      return;
    }
    try {
      if (typeof bridge.forceRebind === 'function') bridge.forceRebind();
      else if (typeof bridge.requestRebind === 'function') bridge.requestRebind();
      else if (typeof bridge.repairListener === 'function') bridge.repairListener();
      toast('已请求系统重新绑定通知监听');
      setTimeout(function () {
        refreshNotificationStatus();
        if (state.route === 'settings') render();
      }, 1200);
    } catch (err) {
      toast('重新绑定监听失败');
    }
  }

  function requestForceRebind() {
    const connected = state.captureStatus && state.captureStatus.connected === true;
    if (!connected) {
      forceRebindNow();
      return;
    }
    openModal(
      '<div class="modal-form">' +
        '<h2 class="modal-title">重新绑定监听</h2>' +
        '<p class="modal-text">当前监听服务已连接。强制重绑可能让系统短暂断开监听，随后会自动恢复；只有在诊断显示「未连接」或更换通知使用权后才建议操作。</p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn primary" data-act="confirm-force-rebind">仍然重绑</button></div>' +
        '</div>'
    );
  }

  function startKeepAlive() {
    const bridge = androidBridge();
    if (!bridge || typeof bridge.startKeepAlive !== 'function') {
      toast('当前版本不支持后台保活');
      return;
    }
    try {
      bridge.startKeepAlive();
      toast('已请求启动后台保活');
      setTimeout(function () {
        refreshNotificationStatus();
        if (state.route === 'settings') render();
      }, 600);
    } catch (err) {
      toast('启动后台保活失败');
    }
  }

  function openNotificationSettings() {
    const bridge = androidBridge();
    if (!bridge) {
      toast('自动记账仅在 Android 安装版可用');
      return;
    }
    try {
      bridge.openNotificationAccessSettings();
    } catch (err) {
      toast('无法打开通知使用权设置');
    }
  }

  function setNativeCapture(enabled) {
    const bridge = androidBridge();
    if (!bridge) return;
    try {
      if (typeof bridge.setCaptureEnabled === 'function') bridge.setCaptureEnabled(!!enabled);
      if (typeof bridge.setCaptureAllApps === 'function') {
        const settings = store.getSettings();
        bridge.setCaptureAllApps(!!settings.automation.captureAllApps);
      }
    } catch (err) {
      /* 原生不可用时忽略 */
    }
  }

  async function syncAutomation(options) {
    const o = options || {};
    if (state.syncing) return { posted: 0, pending: 0, ignored: 0 };
    const bridge = androidBridge();
    if (!bridge) return { posted: 0, pending: 0, ignored: 0 };
    const settings = store.getSettings();
    if (!settings.automation.enabled) return { posted: 0, pending: 0, ignored: 0 };
    if (!state.notificationAccess) {
      refreshNotificationStatus();
      if (!state.notificationAccess) return { posted: 0, pending: 0, ignored: 0 };
    }
    state.syncing = true;
    const ackIds = [];
    const counts = { posted: 0, pending: 0, ignored: 0 };
    try {
      const raw = typeof bridge.pullCaptures === 'function' ? bridge.pullCaptures() : '';
      const payload = raw ? JSON.parse(raw) : { items: [] };
      const items = Array.isArray(payload.items) ? payload.items : [];
      items.forEach(function (capture) {
        const decision = automation.decide(capture, settings, store.getEntries(), store.getPending());
        if (decision.action === 'ignore') {
          ackIds.push(capture.id);
          counts.ignored += 1;
          return;
        }
        const parsed = decision.parsed;
        if (!parsed) {
          ackIds.push(capture.id);
          counts.ignored += 1;
          return;
        }
        if (decision.action === 'post') {
          const entry = store.addEntry({
            type: parsed.type,
            amountCents: parsed.amountCents,
            categoryId: parsed.categoryId,
            accountId: parsed.accountId,
            date: parsed.date,
            time: parsed.time,
            note: parsed.merchant || parsed.title || parsed.text.slice(0, 100),
            source: {
              kind: 'notification',
              packageName: parsed.packageName,
              appName: parsed.appName,
              captureId: parsed.captureId,
              confidence: parsed.confidence,
            },
            dedupeKey: parsed.dedupeKey,
          });
          if (entry) {
            counts.posted += 1;
            ackIds.push(capture.id);
          }
        } else {
          const pending = store.addPending({
            captureId: capture.id,
            packageName: parsed.packageName,
            appName: parsed.appName,
            title: parsed.title,
            text: parsed.text,
            postedAt: parsed.postedAt,
            parsed: parsed,
          });
          if (pending) {
            counts.pending += 1;
            ackIds.push(capture.id);
          }
        }
      });
      if (ackIds.length && typeof bridge.ackCaptures === 'function') {
        bridge.ackCaptures(JSON.stringify(ackIds));
      }
      const dropped = Number(payload.dropped) || 0;
      if (dropped || items.length) {
        store.updateAutomation({ lastSyncAt: new Date().toISOString(), queueDropped: dropped });
      }
      if ((counts.posted || counts.pending) && !o.silent) {
        toast(
          '自动处理 ' +
            (counts.posted + counts.pending) +
            ' 笔' +
            (counts.pending ? '，待确认 ' + counts.pending + ' 笔' : '')
        );
      }
      if (counts.posted || counts.pending) {
        refreshNotificationStatus();
        if (['list', 'review', 'settings'].indexOf(state.route) !== -1) render();
        updateNav();
      }
    } catch (err) {
      /* 原生桥/JSON 异常时保持原队列，下次重试 */
    } finally {
      state.syncing = false;
    }
    return counts;
  }

  function scheduleAutomationSync() {
    refreshNotificationStatus();
    const bridge = androidBridge();
    const settings = store.getSettings();
    if (bridge) {
      // 只要自动记账开启，就保持原生 capture 标志；权限状态暂不可读时不能把它清掉，
      // 否则会形成“JS 清 false → onResume 不启动保活 → 永远不恢复”的死状态。
      if (settings.automation.enabled) {
        setNativeCapture(true);
        if (state.notificationAccess) syncAutomation({ silent: true });
      } else {
        setNativeCapture(false);
      }
    }
    if (state.syncTimer) clearInterval(state.syncTimer);
    state.syncTimer = setInterval(function () {
      if (document.visibilityState === 'visible') syncAutomation({ silent: true });
    }, 15000);
  }

  function showNotificationSetup() {
    openModal(
      '<div class="modal-form">' +
        '<h2 class="modal-title">开启自动记账</h2>' +
        '<p class="modal-text">奶娃记账会读取你授权的通知，自动识别微信、支付宝、云闪付和银行 App 的支付通知，并在本机解析。</p>' +
        '<ul class="about-list">' +
        '<li>需要在系统「通知使用权」里勾选奶娃记账。</li>' +
        '<li>通知内容只在手机本地处理，不上传、不联网。</li>' +
        '<li>原始通知最多保留 14 天 / 1000 条，可随时清空。</li>' +
        '<li>高置信度交易自动入账，其余进入待确认。</li>' +
        '</ul>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">稍后</button>' +
        '<button type="button" class="btn primary" data-act="open-notification-settings">去开启</button></div>' +
        '</div>'
    );
  }

  function enableAutomation() {
    const bridge = androidBridge();
    if (!bridge) {
      toast('自动记账仅在 Android 安装版可用');
      return;
    }
    refreshNotificationStatus();
    if (!state.notificationAccess) {
      state.enableAfterPermission = true;
      showNotificationSetup();
      return;
    }
    store.updateAutomation({ enabled: true });
    setNativeCapture(true);
    render();
    syncAutomation({ silent: false });
    toast('自动记账已开启');
  }

  function disableAutomation() {
    store.updateAutomation({ enabled: false });
    const bridge = androidBridge();
    if (bridge) {
      try {
        if (typeof bridge.setCaptureEnabled === 'function') bridge.setCaptureEnabled(false);
        if (typeof bridge.clearCaptures === 'function') bridge.clearCaptures();
      } catch (err) {
        /* ignore */
      }
    }
    render();
    toast('自动记账已关闭，原始通知已清空');
  }

  /* ---------------- 删除 / 撤销 ---------------- */

  function deleteEntry(id) {
    const removed = store.removeEntry(id);
    if (!removed) return;
    state.lastDeleted = removed;
    clearTimeout(state.undoTimer);
    state.undoTimer = setTimeout(function () {
      state.lastDeleted = null;
    }, 6000);
    render();
    toast('已删除一笔账目', { action: '撤销', act: 'undo-delete', duration: 6000 });
  }

  function undoDelete() {
    if (!state.lastDeleted) return;
    store.restoreEntry(state.lastDeleted);
    state.lastDeleted = null;
    clearTimeout(state.undoTimer);
    render();
    toast('已恢复');
  }

  /* ---------------- Toast / Modal ---------------- */

  function toast(message, opts) {
    const o = opts || {};
    const root = document.getElementById('toastRoot');
    clearTimeout(state.toastTimer);
    root.innerHTML =
      '<div class="toast" role="status">' +
      '<span class="toast-text">' + esc(message) + '</span>' +
      (o.act ? '<button type="button" class="toast-action" data-act="' + esc(o.act) + '">' + esc(o.action || '') + '</button>' : '') +
      '</div>';
    root.classList.add('show');
    state.toastTimer = setTimeout(function () {
      root.classList.remove('show');
      root.innerHTML = '';
    }, o.duration || 2600);
  }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function openModal(html) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = '<div class="modal-backdrop" data-act="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    root.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function () {
      const first = root.querySelector('input:not([type="hidden"]), select, button');
      if (first) first.focus();
    }, 30);
  }

  function closeModal() {
    const root = document.getElementById('modalRoot');
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    state.pendingImport = null;
  }

  function modalError(form, message) {
    const el = form.querySelector('.modal-error');
    if (el) {
      el.textContent = message;
      el.hidden = false;
    }
  }

  /* ---------------- 分类管理 ---------------- */

  function openCategoryModal(id, forcedType) {
    const settings = store.getSettings();
    const cat = id
      ? settings.categories.find(function (c) {
          return c.id === id;
        })
      : null;
    const type = cat ? cat.type : forcedType === 'income' ? 'income' : 'expense';
    const palette = ['#f97316', '#0ea5e9', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444', '#f59e0b', '#6366f1', '#64748b'];
    const color = cat ? cat.color : palette[0];
    openModal(
      '<form data-form="category" class="modal-form">' +
        '<h2 class="modal-title">' + (cat ? '编辑分类' : '新增' + (type === 'income' ? '收入' : '支出') + '分类') + '</h2>' +
        '<input type="hidden" name="id" value="' + esc(cat ? cat.id : '') + '">' +
        '<input type="hidden" name="type" value="' + esc(type) + '">' +
        '<label class="field-block"><span class="field-label">名称</span>' +
        '<input name="name" type="text" maxlength="8" required value="' + esc(cat ? cat.name : '') + '" placeholder="最多 8 个字"></label>' +
        '<label class="field-block"><span class="field-label">图标（一个 emoji）</span>' +
        '<input name="icon" type="text" maxlength="8" value="' + esc(cat ? cat.icon : '🏷️') + '"></label>' +
        '<label class="field-block"><span class="field-label">颜色</span>' +
        '<input name="color" type="color" value="' + esc(color) + '"></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">保存</button></div>' +
        '</form>'
    );
  }

  function handleCategorySubmit(form) {
    const fd = new FormData(form);
    const id = String(fd.get('id') || '');
    const type = String(fd.get('type') || 'expense') === 'income' ? 'income' : 'expense';
    const name = String(fd.get('name') || '').trim();
    const icon = String(fd.get('icon') || '').trim() || '🏷️';
    const color = String(fd.get('color') || '') || '#94a3b8';
    if (!name) {
      modalError(form, '请输入分类名称');
      return;
    }
    const settings = store.getSettings();
    const dup = settings.categories.some(function (c) {
      return c.type === type && c.name === name && c.id !== id;
    });
    if (dup) {
      modalError(form, '同类型下已有同名分类');
      return;
    }
    if (id) store.updateCategory(id, { name: name, icon: icon, color: color });
    else store.addCategory({ name: name, icon: icon, color: color, type: type });
    closeModal();
    render();
    toast(id ? '分类已更新' : '分类已添加');
  }

  function requestDeleteCategory(id) {
    const settings = store.getSettings();
    const cat = settings.categories.find(function (c) {
      return c.id === id;
    });
    if (!cat) return;
    const sameType = settings.categories.filter(function (c) {
      return c.type === cat.type && c.id !== id;
    });
    if (sameType.length === 0) {
      toast('每种类型至少保留一个分类');
      return;
    }
    const used = store.entriesUsingCategory(id);
    if (used.length === 0) {
      openModal(
        '<form data-form="delete-cat" data-id="' + esc(id) + '" class="modal-form">' +
          '<h2 class="modal-title">删除分类</h2>' +
          '<p class="modal-text">确定删除分类「' + esc(cat.name) + '」吗？该分类下没有账目。</p>' +
          '<p class="modal-error" role="alert" hidden></p>' +
          '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
          '<button type="submit" class="btn danger">删除</button></div>' +
          '</form>'
      );
      return;
    }
    openModal(
      '<form data-form="delete-cat" data-id="' + esc(id) + '" class="modal-form">' +
        '<h2 class="modal-title">删除分类</h2>' +
        '<p class="modal-text">分类「' + esc(cat.name) + '」下有 <b>' + used.length + '</b> 笔账目，删除前请选择迁移目标：</p>' +
        '<label class="field-block"><span class="field-label">迁移到</span>' +
        '<select name="target">' +
        sameType
          .map(function (c) {
            return '<option value="' + esc(c.id) + '">' + esc(c.icon) + ' ' + esc(c.name) + '</option>';
          })
          .join('') +
        '</select></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn danger">迁移并删除</button></div>' +
        '</form>'
    );
  }

  function handleDeleteCategory(form) {
    const id = form.getAttribute('data-id');
    const fd = new FormData(form);
    const target = fd.get('target') ? String(fd.get('target')) : '';
    const res = store.deleteCategory(id, target || null);
    if (!res.ok) {
      if (res.count) {
        modalError(form, '该分类下还有 ' + res.count + ' 笔账目，请选择迁移目标');
      } else {
        modalError(form, res.error || '删除失败');
      }
      return;
    }
    closeModal();
    render();
    toast(res.migrated ? '已删除分类，迁移 ' + res.migrated + ' 笔账目' : '分类已删除');
  }

  /* ---------------- 预算 ---------------- */

  function handleBudgetChange(input) {
    const raw = String(input.value || '').trim();
    const settings = store.getSettings();
    let cents = null;
    if (raw) {
      if (/^0*(\.0{1,2})?$/.test(raw)) {
        cents = null;
      } else {
        const parsed = core.parseAmountToCents(raw);
        if (!parsed.ok) {
          toast(parsed.error);
          input.value = '';
          return;
        }
        cents = parsed.cents;
      }
    }
    if (input.getAttribute('data-budget') === 'total') {
      settings.budgets.totalCents = cents;
    } else {
      const catId = input.getAttribute('data-cat');
      if (cents === null) delete settings.budgets.byCategory[catId];
      else settings.budgets.byCategory[catId] = cents;
    }
    store.save();
    input.blur();
    toast('预算已保存');
  }

  /* ---------------- 导出 / 导入 ---------------- */

  function stamp() {
    const d = new Date();
    return (
      String(d.getFullYear()) +
      core.pad2(d.getMonth() + 1) +
      core.pad2(d.getDate()) +
      '-' +
      core.pad2(d.getHours()) +
      core.pad2(d.getMinutes())
    );
  }

  async function saveFile(filename, content, mime) {
    const type = mime || 'text/plain;charset=utf-8';
    if (isTauri) {
      try {
        return !!(await tauriApi.invoke('save_text_file', { filename: filename, content: content, mime: type }));
      } catch (err) {
        return false;
      }
    }
    if (window.DesktopBridge && typeof window.DesktopBridge.saveTextFile === 'function') {
      try {
        const res = await window.DesktopBridge.saveTextFile(filename, content, type);
        return !!(res && res.ok);
      } catch (err) {
        return false;
      }
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.saveTextFile === 'function') {
      try {
        return !!window.AndroidBridge.saveTextFile(filename, type, content);
      } catch (err) {
        return false;
      }
    }
    const blob = new Blob([content], { type: type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 500);
    return true;
  }

  async function exportJson() {
    const backup = store.exportBackup();
    const ok = await saveFile('记账备份-' + stamp() + '.json', JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    toast(ok ? '已导出 JSON 备份' : '未导出（已取消或保存失败）');
  }

  async function exportCsv() {
    const settings = store.getSettings();
    const names = {};
    settings.categories.forEach(function (c) {
      names[c.id] = c.name;
    });
    const csv = core.toCsv(store.getEntries(), {
      categoryName: function (id) {
        return names[id] || '未分类';
      },
      bom: true,
    });
    const ok = await saveFile('记账数据-' + stamp() + '.csv', csv, 'text/csv;charset=utf-8');
    toast(ok ? '已导出 CSV 表格' : '未导出（已取消或保存失败）');
  }

  function openImportJson(result) {
    state.pendingImport = result;
    const skipped = result.skipped ? '，另跳过 ' + result.skipped + ' 条无效记录' : '';
    const pendingCount = Array.isArray(result.pendingRaw) ? result.pendingRaw.length : 0;
    const settingsInfo =
      result.settings && Array.isArray(result.settings.categories)
        ? '包含 ' + result.settings.categories.length + ' 个分类设置'
        : '不含分类设置';
    openModal(
      '<form data-form="import-json" class="modal-form">' +
        '<h2 class="modal-title">导入 JSON 备份</h2>' +
        '<p class="modal-text">可导入 <b>' + result.entries.length + '</b> 笔账目' +
        (pendingCount ? '、<b>' + pendingCount + '</b> 条待确认' : '') + skipped + '，' + settingsInfo + '。</p>' +
        '<label class="radio"><input type="radio" name="mode" value="merge" checked>' +
        '<span><b>合并</b><small>按 id 去重，保留更新时间较新的记录</small></span></label>' +
        '<label class="radio"><input type="radio" name="mode" value="replace">' +
        '<span><b>覆盖</b><small>清空现有账目和预算后导入</small></span></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">开始导入</button></div>' +
        '</form>'
    );
  }

  function handleImportJson(form) {
    const fd = new FormData(form);
    const mode = String(fd.get('mode') || 'merge') === 'replace' ? 'replace' : 'merge';
    const payload = state.pendingImport;
    if (!payload) {
      modalError(form, '导入数据已失效，请重新选择文件');
      return;
    }
    const res = store.importBackup({ entries: payload.entries, pending: payload.pendingRaw || [], settings: payload.settings }, mode);
    const skipped = (res.skipped || 0) + (payload.skipped || 0);
    closeModal();
    state.month = core.currentMonth();
    state.selectedDate = core.todayStr();
    state.filters = { type: 'all', category: 'all', keyword: '' };
    render();
    toast(
      mode === 'replace'
        ? '已覆盖导入 ' + res.imported + ' 笔' + (res.pending ? '、待确认 ' + res.pending + ' 条' : '')
        : '已导入 ' + res.imported + ' 笔（新增 ' + res.added + '，更新 ' + res.updated + (skipped ? '，跳过 ' + skipped : '') + '）' +
          (res.pending ? '，待确认 ' + res.pending + ' 条' : '')
    );
  }

  function processJsonText(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      toast('不是有效的 JSON 文件');
      return;
    }
    const result = core.validateBackup(data);
    if (!result.ok) {
      toast(result.error);
      return;
    }
    if (!result.entries.length) {
      toast('备份中没有可导入的账目');
      return;
    }
    openImportJson(result);
  }

  function onJsonFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast('文件过大（超过 20MB）');
      return;
    }
    file.text().then(processJsonText).catch(function () {
      toast('读取文件失败');
    });
  }

  function decodeText(buffer) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch (err) {
      try {
        return new TextDecoder('gbk').decode(buffer);
      } catch (err2) {
        return new TextDecoder().decode(buffer);
      }
    }
  }

  function processCsvText(text) {
    const settings = store.getSettings();
    const res = core.csvToEntries(text, {
      categories: settings.categories,
      resolveCategory: function (name, type) {
        const hit = settings.categories.find(function (c) {
          return c.type === type && c.name === name;
        });
        if (hit) return hit.id;
        const fallback =
          settings.categories.find(function (c) {
            return c.type === type && c.id === (type === 'income' ? 'other-income' : 'other');
          }) ||
          settings.categories.find(function (c) {
            return c.type === type;
          });
        return fallback ? fallback.id : null;
      },
    });
    if (!res.entries.length) {
      toast('没有解析到有效账目，请检查表头：日期,类型,分类,金额,备注');
      return;
    }
    state.pendingImport = { entries: res.entries, skipped: res.skipped, kind: 'csv', unknownCategories: res.unknownCategories };
    const unknown = res.unknownCategories.length
      ? '<p class="modal-text warn-text">这些分类未找到，已归入「其他」：' + esc(res.unknownCategories.join('、')) + '</p>'
      : '';
    openModal(
      '<form data-form="import-csv" class="modal-form">' +
        '<h2 class="modal-title">导入 CSV 表格</h2>' +
        '<p class="modal-text">解析到 <b>' + res.entries.length + '</b> 笔账目' +
        (res.skipped ? '，跳过 ' + res.skipped + ' 行无效数据' : '') +
        '。导入后会追加到现有账目。</p>' +
        unknown +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">导入</button></div>' +
        '</form>'
    );
  }

  function onCsvFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast('文件过大（超过 20MB）');
      return;
    }
    file
      .arrayBuffer()
      .then(function (buffer) {
        processCsvText(decodeText(buffer));
      })
      .catch(function () {
        toast('读取文件失败');
      });
  }

  async function pickTauriImport(kind) {
    try {
      const picked = await tauriApi.invoke('pick_import_file', { kind: kind });
      if (!picked) return;
      if (kind === 'json') processJsonText(picked.text);
      else processCsvText(picked.text);
    } catch (err) {
      toast('读取文件失败');
    }
  }

  function handleImportCsv(form) {
    const payload = state.pendingImport;
    if (!payload) {
      modalError(form, '导入数据已失效，请重新选择文件');
      return;
    }
    const res = store.importBackup({ entries: payload.entries, settings: null }, 'merge');
    closeModal();
    state.month = core.currentMonth();
    state.selectedDate = core.todayStr();
    render();
    toast('已导入 ' + res.added + ' 笔账目' + (payload.skipped ? '，跳过 ' + payload.skipped + ' 行' : ''));
  }

  function findWechatAccount() {
    const accounts = store.getSettings().accounts || [];
    return (
      accounts.find(function (a) {
        return a.id === 'wechat' || a.name === '微信';
      }) || null
    );
  }

  function ensureWechatAccount() {
    const existing = findWechatAccount();
    if (existing) return existing;
    const created = store.addAccount({ name: '微信', icon: '💬', color: '#07c160' });
    return created || findWechatAccount();
  }

  function readFileBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result);
      };
      reader.onerror = function () {
        reject(new Error('读取文件失败'));
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function wechatSkipText(skippedBy) {
    const bits = [];
    if (skippedBy.duplicate) bits.push('重复 ' + skippedBy.duplicate + ' 行');
    if (skippedBy.neutral) bits.push('不计收支 ' + skippedBy.neutral + ' 行');
    if (skippedBy.special) bits.push('转账/退款 ' + skippedBy.special + ' 行');
    if (skippedBy.invalid) bits.push('无效 ' + skippedBy.invalid + ' 行');
    return bits;
  }

  function openWechatImportPreview(result) {
    const skipped = wechatSkipText(result.skippedBy || {});
    const range = result.dateMin && result.dateMax
      ? result.dateMin + ' 至 ' + result.dateMax
      : '无';
    openModal(
      '<form data-form="import-wechat" class="modal-form">' +
        '<h2 class="modal-title">导入微信账单</h2>' +
        '<p class="modal-text">从 <b>' + Number(result.totalRows) + '</b> 行明细中识别到 <b>' + result.items.length + '</b> 笔可导入的收入/支出。</p>' +
        '<div class="import-summary">' +
          '<div><span>日期范围</span><b>' + esc(range) + '</b></div>' +
          '<div><span>可导入</span><b>' + result.items.length + ' 笔</b></div>' +
          '<div><span>支出合计</span><b>¥' + esc(core.formatCents(result.expenseCents)) + '</b></div>' +
          '<div><span>收入合计</span><b>¥' + esc(core.formatCents(result.incomeCents)) + '</b></div>' +
        '</div>' +
        (skipped.length ? '<p class="field-hint">已跳过：' + esc(skipped.join('、')) + '。</p>' : '') +
        '<p class="field-hint">分类会按商户关键词自动匹配，无法判断的归入「其他」；账户统一使用微信账户。导入前建议先备份。</p>' +
        '<p class="import-backup"><button type="button" class="btn ghost sm" data-act="export-json">先导出 JSON 备份</button></p>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">导入 ' + result.items.length + ' 笔</button></div>' +
        '</form>'
    );
  }

  async function onWechatFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast('文件过大（超过 20MB）');
      return;
    }
    if (!window.XLSX || !window.DKA.wechatImport) {
      toast('xlsx 解析库未加载，请重新打开应用');
      return;
    }
    try {
      const buffer = await readFileBuffer(file);
      const settings = store.getSettings();
      let account = findWechatAccount();
      const result = window.DKA.wechatImport.parseWorkbook(new Uint8Array(buffer), {
        settings: settings,
        accountId: account ? account.id : 'wechat',
        existingEntries: store.getEntries(),
      });
      if (!result.ok) {
        toast(result.error || '无法解析微信账单');
        return;
      }
      if (!result.items.length) {
        toast('没有新的可导入账单');
        return;
      }
      if (!account) {
        account = ensureWechatAccount();
        const fallbackAccount = account || (store.getSettings().accounts || [])[0];
        if (fallbackAccount) {
          result.items.forEach(function (entry) {
            entry.accountId = fallbackAccount.id;
          });
        }
      }
      state.pendingWechatImport = result;
      openWechatImportPreview(result);
    } catch (err) {
      toast('读取微信账单失败');
    }
  }

  function handleWechatImport(form) {
    const payload = state.pendingWechatImport;
    if (!payload || !payload.items || !payload.items.length) {
      modalError(form, '导入数据已失效，请重新选择文件');
      return;
    }
    const existing = new Set();
    store.getEntries().forEach(function (e) {
      if (e.externalId) existing.add(String(e.externalId));
    });
    const fresh = payload.items.filter(function (e) {
      return !existing.has(String(e.externalId));
    });
    if (!fresh.length) {
      closeModal();
      state.pendingWechatImport = null;
      toast('没有新的可导入账单（重复已跳过）');
      return;
    }
    store.addMany(fresh);
    const latestDate = fresh.map(function (e) { return e.date; }).sort().pop();
    state.pendingWechatImport = null;
    closeModal();
    state.month = latestDate ? latestDate.slice(0, 7) : core.currentMonth();
    state.selectedDate = latestDate || core.todayStr();
    state.filters = { type: 'all', category: 'all', keyword: '' };
    go('list');
    toast('已导入 ' + fresh.length + ' 笔微信账单');
  }

  function confirmClear() {
    openModal(
      '<form data-form="clear-all" class="modal-form">' +
        '<h2 class="modal-title">清空所有账目</h2>' +
        '<p class="modal-text">将删除全部 <b>' + store.getEntries().length + '</b> 笔账目、<b>' + store.getPending().length + '</b> 条待确认和预算设置；分类、账户会保留。此操作无法撤销，建议先导出 JSON 备份。</p>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn danger">确认清空</button></div>' +
        '</form>'
    );
  }

  function confirmSeed() {
    openModal(
      '<form data-form="seed" class="modal-form">' +
        '<h2 class="modal-title">载入示例数据</h2>' +
        '<p class="modal-text">会新增最近三个月的演示账目，方便预览统计和日历效果。可随时用「清空所有账目」删除。</p>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">载入</button></div>' +
        '</form>'
    );
  }

  /* ---------------- 待确认 / 账户 / 自动记账操作 ---------------- */

  function pendingById(id) {
    return store.getPending().find(function (p) {
      return p.id === id;
    }) || null;
  }

  function openReview() {
    go('review');
  }

  function approvePendingAction(id) {
    const pending = pendingById(id);
    if (!pending) {
      toast('待确认记录不存在');
      return;
    }
    if (pending.parsed.type === 'transfer') {
      openTransferPending(id);
      return;
    }
    if (!pending.parsed.accountId) {
      openEditPending(id);
      toast('请先选择账户');
      return;
    }
    const entry = store.approvePending(id);
    if (!entry) {
      toast('入账失败，请检查账户和分类');
      return;
    }
    render();
    toast('已确认入账 ¥' + core.formatCents(entry.amountCents));
  }

  function ignorePendingAction(id) {
    if (!store.removePending(id)) return;
    render();
    toast('已忽略这笔通知');
  }

  function bulkApprovePending() {
    const list = store.getPending().filter(function (p) {
      return p.parsed.type !== 'transfer' && !p.parsed.refund && p.parsed.accountId;
    });
    let done = 0;
    list.forEach(function (p) {
      if (store.approvePending(p.id)) done += 1;
    });
    render();
    toast(done ? '已确认 ' + done + ' 笔' : '没有可批量确认的记录');
  }

  function categoryOptions(type, selected) {
    return store.getSettings().categories
      .filter(function (c) {
        return !type || c.type === type;
      })
      .map(function (c) {
        return (
          '<option value="' + esc(c.id) + '"' + (c.id === selected ? ' selected' : '') + '>' +
          (c.type === 'income' ? '收入' : '支出') + ' · ' + esc(c.name) +
          '</option>'
        );
      })
      .join('');
  }

  function accountOptions(selected) {
    return store.getSettings().accounts
      .map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === selected ? ' selected' : '') + '>' + esc(a.icon) + ' ' + esc(a.name) + '</option>';
      })
      .join('');
  }

  function openEditPending(id) {
    const pending = pendingById(id);
    if (!pending) return;
    const parsed = pending.parsed;
    const type = parsed.type === 'income' ? 'income' : 'expense';
    openModal(
      '<form data-form="edit-pending" data-id="' + esc(id) + '" class="modal-form">' +
        '<h2 class="modal-title">编辑待确认</h2>' +
        '<p class="modal-text">' + esc(pending.appName) + ' · ' + esc(pending.title || '通知') + '</p>' +
        '<label class="field-block"><span class="field-label">类型</span><select name="type">' +
        '<option value="expense"' + (type === 'expense' ? ' selected' : '') + '>支出</option>' +
        '<option value="income"' + (type === 'income' ? ' selected' : '') + '>收入</option>' +
        '</select></label>' +
        '<label class="field-block"><span class="field-label">金额</span>' +
        '<input name="amount" type="text" inputmode="decimal" value="' + esc(core.centsToPlain(parsed.amountCents)) + '"></label>' +
        '<label class="field-block"><span class="field-label">日期</span>' +
        '<input name="date" type="date" value="' + esc(parsed.date) + '"></label>' +
        '<label class="field-block"><span class="field-label">时间</span>' +
        '<input name="time" type="time" value="' + esc(parsed.time || '') + '"></label>' +
        '<label class="field-block"><span class="field-label">账户</span><select name="accountId">' + accountOptions(parsed.accountId) + '</select></label>' +
        '<label class="field-block"><span class="field-label">分类</span><select name="categoryId">' + categoryOptions(null, parsed.categoryId) + '</select></label>' +
        '<label class="field-block"><span class="field-label">商户 / 备注</span>' +
        '<input name="merchant" type="text" maxlength="60" value="' + esc(parsed.merchant) + '"></label>' +
        '<label class="radio"><input type="checkbox" name="remember" value="1" checked>' +
        '<span><b>记住该商户分类</b><small>以后同一商户自动使用这个分类</small></span></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">保存并确认</button></div>' +
        '</form>'
    );
  }

  function openTransferPending(id) {
    const pending = pendingById(id);
    if (!pending) return;
    const accounts = store.getSettings().accounts;
    if (accounts.length < 2) {
      toast('至少需要两个账户才能记录转账');
      return;
    }
    const fromDefault = pending.parsed.accountId || accounts[0].id;
    const toDefault = (accounts.find(function (a) { return a.id !== fromDefault; }) || accounts[0]).id;
    openModal(
      '<form data-form="transfer-pending" data-id="' + esc(id) + '" class="modal-form">' +
        '<h2 class="modal-title">标记为账户间转账</h2>' +
        '<p class="modal-text">转账不会计入收入和支出，只用于记录资金在账户间移动。</p>' +
        '<label class="field-block"><span class="field-label">金额</span>' +
        '<input name="amount" type="text" inputmode="decimal" value="' + esc(core.centsToPlain(pending.parsed.amountCents)) + '"></label>' +
        '<label class="field-block"><span class="field-label">日期</span>' +
        '<input name="date" type="date" value="' + esc(pending.parsed.date) + '"></label>' +
        '<label class="field-block"><span class="field-label">时间</span>' +
        '<input name="time" type="time" value="' + esc(pending.parsed.time || core.nowTimeStr()) + '"></label>' +
        '<label class="field-block"><span class="field-label">转出账户</span><select name="from">' + accountOptions(fromDefault) + '</select></label>' +
        '<label class="field-block"><span class="field-label">转入账户</span><select name="to">' + accountOptions(toDefault) + '</select></label>' +
        '<label class="field-block"><span class="field-label">备注</span>' +
        '<input name="note" type="text" maxlength="60" value="' + esc(pending.parsed.merchant || '') + '"></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">保存转账</button></div>' +
        '</form>'
    );
  }

  function openTransferEdit(id) {
    const entry = store.getEntry(id);
    if (!entry || entry.type !== 'transfer') return;
    const accounts = store.getSettings().accounts;
    openModal(
      '<form data-form="transfer-edit" data-id="' + esc(id) + '" class="modal-form">' +
        '<h2 class="modal-title">编辑转账</h2>' +
        '<label class="field-block"><span class="field-label">金额</span>' +
        '<input name="amount" type="text" inputmode="decimal" value="' + esc(core.centsToPlain(entry.amountCents)) + '"></label>' +
        '<label class="field-block"><span class="field-label">日期</span>' +
        '<input name="date" type="date" value="' + esc(entry.date) + '"></label>' +
        '<label class="field-block"><span class="field-label">时间</span>' +
        '<input name="time" type="time" value="' + esc(entry.time || '') + '"></label>' +
        '<label class="field-block"><span class="field-label">转出账户</span><select name="from">' + accountOptions(entry.fromAccountId || entry.accountId) + '</select></label>' +
        '<label class="field-block"><span class="field-label">转入账户</span><select name="to">' + accountOptions(entry.toAccountId || entry.accountId) + '</select></label>' +
        '<label class="field-block"><span class="field-label">备注</span>' +
        '<input name="note" type="text" maxlength="60" value="' + esc(entry.note || '') + '"></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">保存</button></div>' +
        '</form>'
    );
  }

  function openAccountModal(id) {
    const settings = store.getSettings();
    const account = id
      ? settings.accounts.find(function (a) {
          return a.id === id;
        })
      : null;
    openModal(
      '<form data-form="account" class="modal-form">' +
        '<h2 class="modal-title">' + (account ? '编辑账户' : '新增账户') + '</h2>' +
        '<input type="hidden" name="id" value="' + esc(account ? account.id : '') + '">' +
        '<label class="field-block"><span class="field-label">名称</span>' +
        '<input name="name" type="text" maxlength="12" required value="' + esc(account ? account.name : '') + '" placeholder="例如：招商银行"></label>' +
        '<label class="field-block"><span class="field-label">图标</span>' +
        '<input name="icon" type="text" maxlength="8" value="' + esc(account ? account.icon : '💳') + '"></label>' +
        '<label class="field-block"><span class="field-label">颜色</span>' +
        '<input name="color" type="color" value="' + esc(account ? account.color : '#6366f1') + '"></label>' +
        '<label class="field-block"><span class="field-label">卡尾号（可选，4 位）</span>' +
        '<input name="cardTail" type="text" inputmode="numeric" maxlength="4" value="' + esc(account && account.cardTail ? account.cardTail : '') + '" placeholder="例如 8888"></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">保存</button></div>' +
        '</form>'
    );
  }

  function requestDeleteAccount(id) {
    const usage = store.accountUsage(id);
    if (usage > 0) {
      toast('该账户下还有 ' + usage + ' 条记录，不能删除，只能改名');
      return;
    }
    const account = store.getSettings().accounts.find(function (a) {
      return a.id === id;
    });
    if (!account) return;
    openModal(
      '<form data-form="delete-account" data-id="' + esc(id) + '" class="modal-form">' +
        '<h2 class="modal-title">删除账户</h2>' +
        '<p class="modal-text">确定删除「' + esc(account.name) + '」吗？该账户下没有记录。</p>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn danger">删除</button></div>' +
        '</form>'
    );
  }

  function openParseTest() {
    const packages = Object.keys(automation.KNOWN_APPS);
    openModal(
      '<form data-form="parse-test" class="modal-form">' +
        '<h2 class="modal-title">解析测试</h2>' +
        '<p class="modal-text">粘贴一条真实通知，看看会被解析成什么。用来在真机上校准模板。</p>' +
        '<label class="field-block"><span class="field-label">应用包名</span>' +
        '<input name="packageName" type="text" value="com.tencent.mm" list="dka-packages">' +
        '<datalist id="dka-packages">' + packages.map(function (p) { return '<option value="' + esc(p) + '">' + esc(automation.KNOWN_APPS[p].name) + '</option>'; }).join('') + '</datalist></label>' +
        '<label class="field-block"><span class="field-label">通知标题</span>' +
        '<input name="title" type="text" placeholder="例如：微信支付"></label>' +
        '<label class="field-block"><span class="field-label">通知正文</span>' +
        '<textarea name="text" rows="4" placeholder="例如：微信支付凭证：向“美团”付款 25.80元"></textarea></label>' +
        '<p class="modal-error" role="alert" hidden></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">取消</button>' +
        '<button type="submit" class="btn primary">解析</button></div>' +
        '</form>'
    );
  }

  function showParseResult(parsed, capture) {
    state.testParsed = parsed;
    const body = parsed.ignore
      ? '<p class="modal-text">结果：忽略（' + esc(parsed.reason || '未识别') + '）</p>'
      : '<div class="parse-result">' +
        '<div class="parse-row"><span>类型</span><b>' + (parsed.type === 'income' ? '收入' : parsed.type === 'transfer' ? '转账' : '支出') + '</b></div>' +
        '<div class="parse-row"><span>金额</span><b>¥' + esc(core.formatCents(parsed.amountCents)) + '</b></div>' +
        '<div class="parse-row"><span>商户</span><b>' + esc(parsed.merchant || '—') + '</b></div>' +
        '<div class="parse-row"><span>账户</span><b>' + esc(parsed.accountId || '未确定') + '</b></div>' +
        '<div class="parse-row"><span>分类</span><b>' + esc(parsed.categoryId || '—') + '</b></div>' +
        '<div class="parse-row"><span>置信度</span><b>' + Math.round(parsed.confidence * 100) + '%</b></div>' +
        (parsed.warnings.length ? '<p class="field-hint">提示：' + esc(parsed.warnings.join('；')) + '</p>' : '') +
        '</div>';
    openModal(
      '<div class="modal-form">' +
        '<h2 class="modal-title">解析结果</h2>' +
        body +
        '<p class="modal-text">' + esc((capture.title || '') + ' ' + (capture.text || '')) + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="close-modal">关闭</button>' +
        (parsed.ignore ? '' : '<button type="button" class="btn primary" data-act="test-to-pending">加入待确认</button>') +
        '</div>' +
        '</div>'
    );
  }
  function handleEditPendingSubmit(form) {
    const id = form.getAttribute('data-id');
    const fd = new FormData(form);
    const type = String(fd.get('type') || 'expense') === 'income' ? 'income' : 'expense';
    const amount = core.parseAmountToCents(fd.get('amount'));
    if (!amount.ok) return modalError(form, amount.error);
    const date = String(fd.get('date') || '');
    if (!core.isValidDateStr(date)) return modalError(form, '请选择有效日期');
    const time = String(fd.get('time') || '');
    if (time && !core.isValidTimeStr(time)) return modalError(form, '请选择有效时间');
    const accountId = String(fd.get('accountId') || '');
    const categoryId = String(fd.get('categoryId') || '');
    const category = store.getSettings().categories.find(function (c) {
      return c.id === categoryId;
    });
    if (!category || category.type !== type) return modalError(form, '请选择对应类型的分类');
    const merchant = String(fd.get('merchant') || '').trim();
    const remember = !!fd.get('remember');
    const entry = store.approvePending(id, {
      type: type,
      amountCents: amount.cents,
      date: date,
      time: time,
      accountId: accountId,
      categoryId: categoryId,
      merchant: merchant,
    });
    if (!entry) return modalError(form, '入账失败，请检查账户');
    if (remember && merchant) store.addMerchantRule(merchant, categoryId);
    closeModal();
    render();
    toast('已确认入账 ¥' + core.formatCents(entry.amountCents));
  }

  function handleTransferPendingSubmit(form) {
    const id = form.getAttribute('data-id');
    const fd = new FormData(form);
    const amount = core.parseAmountToCents(fd.get('amount'));
    if (!amount.ok) return modalError(form, amount.error);
    const date = String(fd.get('date') || '');
    if (!core.isValidDateStr(date)) return modalError(form, '请选择有效日期');
    const time = String(fd.get('time') || '');
    if (time && !core.isValidTimeStr(time)) return modalError(form, '请选择有效时间');
    const from = String(fd.get('from') || '');
    const to = String(fd.get('to') || '');
    if (!from || !to || from === to) return modalError(form, '转出和转入账户不能相同');
    const note = String(fd.get('note') || '').trim();
    const entry = store.approvePending(id, {
      type: 'transfer',
      amountCents: amount.cents,
      date: date,
      time: time,
      fromAccountId: from,
      toAccountId: to,
      accountId: from,
      merchant: note,
    });
    if (!entry) return modalError(form, '转账保存失败');
    closeModal();
    render();
    toast('已记为账户间转账');
  }

  function handleTransferEditSubmit(form) {
    const id = form.getAttribute('data-id');
    const fd = new FormData(form);
    const amount = core.parseAmountToCents(fd.get('amount'));
    if (!amount.ok) return modalError(form, amount.error);
    const date = String(fd.get('date') || '');
    if (!core.isValidDateStr(date)) return modalError(form, '请选择有效日期');
    const time = String(fd.get('time') || '');
    if (time && !core.isValidTimeStr(time)) return modalError(form, '请选择有效时间');
    const from = String(fd.get('from') || '');
    const to = String(fd.get('to') || '');
    if (!from || !to || from === to) return modalError(form, '转出和转入账户不能相同');
    const updated = store.updateEntry(id, {
      amountCents: amount.cents,
      date: date,
      time: time,
      fromAccountId: from,
      toAccountId: to,
      accountId: from,
      note: String(fd.get('note') || '').trim(),
    });
    if (!updated) return modalError(form, '保存失败');
    closeModal();
    render();
    toast('转账已更新');
  }

  function handleAccountSubmit(form) {
    const fd = new FormData(form);
    const id = String(fd.get('id') || '');
    const name = String(fd.get('name') || '').trim();
    if (!name) return modalError(form, '请输入账户名称');
    const payload = {
      name: name,
      icon: String(fd.get('icon') || '').trim() || '💳',
      color: String(fd.get('color') || '') || '#6366f1',
      cardTail: String(fd.get('cardTail') || '').trim(),
    };
    const account = id ? store.updateAccount(id, payload) : store.addAccount(payload);
    if (!account) return modalError(form, '账户名称已存在或输入无效');
    closeModal();
    render();
    toast(id ? '账户已更新' : '账户已添加');
  }

  function handleDeleteAccount(form) {
    const id = form.getAttribute('data-id');
    const result = store.deleteAccount(id);
    if (!result.ok) {
      modalError(form, result.count ? '该账户下还有 ' + result.count + ' 条记录' : result.error || '删除失败');
      return;
    }
    closeModal();
    render();
    toast('账户已删除');
  }

  function handleParseTest(form) {
    const fd = new FormData(form);
    const packageName = String(fd.get('packageName') || '').trim();
    const title = String(fd.get('title') || '').trim();
    const text = String(fd.get('text') || '').trim();
    if (!text) return modalError(form, '请输入通知正文');
    const capture = {
      id: 'test-' + Date.now(),
      packageName: packageName,
      appName: (automation.KNOWN_APPS[packageName] && automation.KNOWN_APPS[packageName].name) || '其他应用',
      title: title,
      text: text,
      postedAt: Date.now(),
    };
    const parsed = automation.parseCapture(capture, store.getSettings());
    showParseResult(parsed, capture);
  }

  function handlePackageAccountChange(select) {
    const pkg = select.getAttribute('data-package-account');
    const value = select.value;
    if (!pkg) return;
    const settings = store.getSettings();
    const mapping = Object.assign({}, settings.automation.packageAccounts);
    mapping[pkg] = value;
    store.updateAutomation({ packageAccounts: mapping });
    render();
    toast('应用账户映射已保存');
  }

  /* ---------------- 文件选择 ---------------- */

  function resetFileInput(input) {
    if (input) input.value = '';
  }

  /* ---------------- 事件绑定 ---------------- */

  function bindEvents() {
    document.addEventListener('click', function (event) {
      const el = event.target.closest('[data-act]');
      if (!el) return;
      const act = el.getAttribute('data-act');

      switch (act) {
        case 'list-view':
          setListView(el.getAttribute('data-view'));
          break;
        case 'open-day-picker':
          if (Date.now() < state.suppressDayPickerUntil) break;
          openDayPicker();
          break;
        case 'day-prev':
          changeDay(-1);
          break;
        case 'day-next':
          changeDay(1);
          break;
        case 'day-today':
          goToday();
          break;
        case 'picker-prev-month':
          state.pickerMonth = core.addMonths(state.pickerMonth || core.monthOf(state.selectedDate), -1);
          renderDayPicker();
          break;
        case 'picker-next-month':
          state.pickerMonth = core.addMonths(state.pickerMonth || core.monthOf(state.selectedDate), 1);
          renderDayPicker();
          break;
        case 'picker-select-date': {
          const picked = el.getAttribute('data-date');
          closeModal();
          setListDate(picked);
          break;
        }
        case 'picker-today':
          closeModal();
          goToday();
          break;
        case 'stats-mode':
          setStatsMode(el.getAttribute('data-mode'));
          break;
        case 'stats-type':
          setStatsType(el.getAttribute('data-type'));
          break;
        case 'year-prev':
          changeYear(-1);
          break;
        case 'year-next':
          changeYear(1);
          break;
        case 'month-prev':
          changeMonth(-1);
          break;
        case 'month-next':
          changeMonth(1);
          break;
        case 'month-today':
          goCurrentMonth();
          break;
        case 'filter-type':
          state.filters.type = el.getAttribute('data-type');
          state.filters.category = 'all';
          render();
          break;
        case 'filter-cat':
          state.filters.category = el.getAttribute('data-cat');
          render();
          break;
        case 'clear-filters':
          state.filters = { type: 'all', category: 'all', keyword: '' };
          render();
          break;
        case 'edit-entry': {
          const editId = el.getAttribute('data-id');
          const target = store.getEntry(editId);
          if (target && target.type === 'transfer') openTransferEdit(editId);
          else openEdit(editId);
          break;
        }
        case 'open-review':
          openReview();
          break;
        case 'open-add': {
          const date =
            state.route === 'calendar' || (state.route === 'list' && state.listView === 'day')
              ? state.selectedDate
              : core.todayStr();
          startAdd(date);
          break;
        }
        case 'approve-pending':
          approvePendingAction(el.getAttribute('data-id'));
          break;
        case 'ignore-pending':
          ignorePendingAction(el.getAttribute('data-id'));
          break;
        case 'bulk-approve':
          bulkApprovePending();
          break;
        case 'edit-pending':
          openEditPending(el.getAttribute('data-id'));
          break;
        case 'transfer-pending':
          openTransferPending(el.getAttribute('data-id'));
          break;
        case 'open-notification-settings':
          if (!store.getSettings().automation.enabled) state.enableAfterPermission = true;
          openNotificationSettings();
          break;
        case 'clear-captures': {
          const bridge = androidBridge();
          if (bridge && typeof bridge.clearCaptures === 'function') bridge.clearCaptures();
          refreshNotificationStatus();
          render();
          toast('原始通知队列已清空');
          break;
        }
        case 'refresh-capture-status':
          refreshNotificationStatus();
          render();
          toast('通知状态已刷新');
          break;
        case 'reset-diagnostics': {
          const bridge = androidBridge();
          if (bridge && typeof bridge.resetDiagnostics === 'function') bridge.resetDiagnostics();
          refreshNotificationStatus();
          render();
          toast('诊断计数已重置');
          break;
        }
        case 'force-rebind':
          requestForceRebind();
          break;
        case 'confirm-force-rebind':
          closeModal();
          forceRebindNow();
          break;
        case 'start-keepalive':
          startKeepAlive();
          break;
        case 'repair-listener':
        case 'rebind-listener': {
          const bridge = androidBridge();
          if (!bridge) {
            toast('仅 Android 安装版支持');
            break;
          }
          try {
            if (typeof bridge.repairListener === 'function') bridge.repairListener();
            else if (typeof bridge.requestRebind === 'function') bridge.requestRebind();
            toast('已尝试启用组件并请求系统重新绑定');
            setTimeout(function () {
              refreshNotificationStatus();
              if (state.route === 'settings') render();
            }, 1000);
          } catch (err) {
            toast('修复监听失败');
          }
          break;
        }
        case 'open-app-settings': {
          const bridge = androidBridge();
          if (!bridge || typeof bridge.openAppSettings !== 'function') {
            toast('仅 Android 安装版支持');
            break;
          }
          try {
            bridge.openAppSettings();
          } catch (err) {
            toast('无法打开应用设置');
          }
          break;
        }
        case 'open-battery-settings': {
          const bridge = androidBridge();
          if (!bridge || typeof bridge.openBatterySettings !== 'function') {
            toast('仅 Android 安装版支持');
            break;
          }
          try {
            bridge.openBatterySettings();
          } catch (err) {
            toast('无法打开电池设置');
          }
          break;
        }
        case 'inject-test-capture': {
          const bridge = androidBridge();
          if (!bridge || typeof bridge.injectTestCapture !== 'function') {
            toast('当前版本不支持测试通知');
            break;
          }
          let injected = false;
          try {
            injected = !!bridge.injectTestCapture();
          } catch (err) {
            injected = false;
          }
          if (!injected) {
            toast('原生捕获未开启：请先打开自动记账并授予通知使用权');
            refreshNotificationStatus();
            render();
            break;
          }
          syncAutomation({ silent: false }).then(function (counts) {
            refreshNotificationStatus();
            if (state.route === 'settings') render();
            if (!counts.posted && !counts.pending) {
              toast('测试通知已入队，但没有生成账目，请查看诊断/解析测试');
            }
          });
          break;
        }
        case 'parse-test':
          openParseTest();
          break;
        case 'test-to-pending': {
          const parsed = state.testParsed;
          if (!parsed || parsed.ignore) {
            closeModal();
            break;
          }
          const pending = store.addPending({
            captureId: parsed.captureId,
            packageName: parsed.packageName,
            appName: parsed.appName,
            title: parsed.title,
            text: parsed.text,
            postedAt: parsed.postedAt,
            parsed: parsed,
          });
          state.testParsed = null;
          closeModal();
          render();
          toast(pending ? '已加入待确认' : '加入待确认失败');
          break;
        }
        case 'new-account':
          openAccountModal(null);
          break;
        case 'edit-account':
          openAccountModal(el.getAttribute('data-id'));
          break;
        case 'delete-account':
          requestDeleteAccount(el.getAttribute('data-id'));
          break;
        case 'del-entry':
          deleteEntry(el.getAttribute('data-id'));
          break;
        case 'undo-delete':
          undoDelete();
          break;
        case 'form-type': {
          captureForm();
          state.form.type = el.getAttribute('data-type') === 'income' ? 'income' : 'expense';
          const cats = store.getSettings().categories.filter(function (c) {
            return c.type === state.form.type;
          });
          if (
            !cats.some(function (c) {
              return c.id === state.form.categoryId;
            })
          ) {
            state.form.categoryId = cats.length ? cats[0].id : null;
          }
          render();
          break;
        }
        case 'pick-cat': {
          captureForm();
          state.form.categoryId = el.getAttribute('data-cat');
          document.querySelectorAll('#catGrid .cat').forEach(function (btn) {
            btn.classList.toggle('active', btn.getAttribute('data-cat') === state.form.categoryId);
          });
          break;
        }
        case 'quick-date': {
          const date = el.getAttribute('data-date');
          state.form.date = date;
          const input = $('#dateInput');
          if (input) input.value = date;
          document.querySelectorAll('.quick-dates .chip').forEach(function (chip) {
            chip.classList.toggle('active', chip.getAttribute('data-date') === date);
          });
          break;
        }
        case 'cancel-edit': {
          const back = state.returnTo || 'list';
          state.editingId = null;
          resetForm();
          go(back);
          break;
        }
        case 'pick-day':
          state.selectedDate = el.getAttribute('data-date');
          render();
          break;
        case 'add-for-day':
          startAdd(el.getAttribute('data-date'));
          break;
        case 'toggle-theme':
          toggleTheme();
          break;
        case 'set-theme':
          store.setTheme(el.getAttribute('data-theme'));
          render();
          break;
        case 'set-ui-style':
          if (typeof store.setUiStyle === 'function') store.setUiStyle(el.getAttribute('data-style'));
          render();
          break;
        case 'new-cat':
          openCategoryModal(null, el.getAttribute('data-type'));
          break;
        case 'edit-cat':
          openCategoryModal(el.getAttribute('data-id'), null);
          break;
        case 'delete-cat':
          requestDeleteCategory(el.getAttribute('data-id'));
          break;
        case 'export-json':
          exportJson();
          break;
        case 'export-csv':
          exportCsv();
          break;
        case 'import-json': {
          if (isTauri) {
            pickTauriImport('json');
            break;
          }
          const input = document.getElementById('jsonFile');
          resetFileInput(input);
          input.click();
          break;
        }
        case 'import-csv': {
          if (isTauri) {
            pickTauriImport('csv');
            break;
          }
          const input = document.getElementById('csvFile');
          resetFileInput(input);
          input.click();
          break;
        }
        case 'import-wechat': {
          const input = document.getElementById('wechatFile');
          if (!input) {
            toast('当前版本不支持文件选择');
            break;
          }
          resetFileInput(input);
          input.click();
          break;
        }
        case 'seed-sample':
          confirmSeed();
          break;
        case 'clear-all':
          confirmClear();
          break;
        case 'close-modal':
          closeModal();
          break;
        case 'modal-backdrop':
          if (event.target === el) closeModal();
          break;
        default:
          break;
      }
    });

    let composing = false;
    document.addEventListener('compositionstart', function () {
      composing = true;
    });
    document.addEventListener('compositionend', function (event) {
      composing = false;
      const el = event.target;
      if (el && el.id === 'searchInput') {
        state.filters.keyword = el.value;
        state.searchCaret = el.value.length;
        state.focusSearch = true;
        if (state.searchTimer) {
          clearTimeout(state.searchTimer);
          state.searchTimer = null;
        }
        render();
      }
    });

    document.addEventListener('input', function (event) {
      const el = event.target;
      if (el && el.id === 'searchInput') {
        state.filters.keyword = el.value;
        state.searchCaret = el.selectionStart || el.value.length;
        // 中文输入法合成期间不重绘，避免打断候选词
        if (composing) return;
        state.focusSearch = true;
        if (state.searchTimer) clearTimeout(state.searchTimer);
        // 输入停顿 140ms 后再重绘，避免每个按键都重建列表
        state.searchTimer = setTimeout(function () {
          state.searchTimer = null;
          render();
        }, 140);
      }
    });

    document.addEventListener('change', function (event) {
      const el = event.target;
      if (!el) return;
      if (el.getAttribute && el.getAttribute('data-budget')) {
        handleBudgetChange(el);
        return;
      }
      if (el.getAttribute && el.getAttribute('data-package-account')) {
        handlePackageAccountChange(el);
        return;
      }
      if (el.id === 'dateInput') {
        if (core.isValidDateStr(el.value)) {
          state.form.date = el.value;
          document.querySelectorAll('.quick-dates .chip').forEach(function (chip) {
            chip.classList.toggle('active', chip.getAttribute('data-date') === el.value);
          });
        }
      }
      if (el.id === 'timeInput') {
        state.form.time = el.value;
      }
    });

    document.addEventListener('submit', function (event) {
      const form = event.target;
      if (form.id === 'entryForm') {
        event.preventDefault();
        handleSave(form);
        return;
      }
      const kind = form.getAttribute('data-form');
      if (!kind) return;
      event.preventDefault();
      if (kind === 'category') handleCategorySubmit(form);
      else if (kind === 'delete-cat') handleDeleteCategory(form);
      else if (kind === 'import-json') handleImportJson(form);
      else if (kind === 'import-csv') handleImportCsv(form);
      else if (kind === 'import-wechat') handleWechatImport(form);
      else if (kind === 'edit-pending') handleEditPendingSubmit(form);
      else if (kind === 'transfer-pending') handleTransferPendingSubmit(form);
      else if (kind === 'transfer-edit') handleTransferEditSubmit(form);
      else if (kind === 'account') handleAccountSubmit(form);
      else if (kind === 'delete-account') handleDeleteAccount(form);
      else if (kind === 'parse-test') handleParseTest(form);
      else if (kind === 'clear-all') {
        store.clearEntries();
        closeModal();
        state.month = core.currentMonth();
        state.selectedDate = core.todayStr();
        state.filters = { type: 'all', category: 'all', keyword: '' };
        render();
        toast('已清空所有账目和待确认');
      } else if (kind === 'seed') {
        const count = store.seedSample();
        closeModal();
        state.month = core.currentMonth();
        state.selectedDate = core.todayStr();
        render();
        toast('已载入 ' + count + ' 笔示例数据');
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeModal();
    });

    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('dka:resume', function () {
      refreshNotificationStatus();
      if (state.enableAfterPermission && state.notificationAccess && androidBridge()) {
        state.enableAfterPermission = false;
        enableAutomation();
        return;
      }
      const settings = store.getSettings();
      if (settings.automation.enabled && state.notificationAccess && androidBridge()) {
        setNativeCapture(true);
        syncAutomation({ silent: false });
      }
      if (state.route === 'settings' || state.route === 'list') render();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      refreshNotificationStatus();
      const settings = store.getSettings();
      if (settings.automation.enabled && state.notificationAccess && androidBridge()) {
        syncAutomation({ silent: true });
      }
    });

    const jsonInput = document.getElementById('jsonFile');
    if (jsonInput) {
      jsonInput.addEventListener('change', function () {
        const file = this.files && this.files[0];
        resetFileInput(this);
        onJsonFile(file);
      });
    }
    const csvInput = document.getElementById('csvFile');
    if (csvInput) {
      csvInput.addEventListener('change', function () {
        const file = this.files && this.files[0];
        resetFileInput(this);
        onCsvFile(file);
      });
    }
    const wechatInput = document.getElementById('wechatFile');
    if (wechatInput) {
      wechatInput.addEventListener('change', function () {
        const file = this.files && this.files[0];
        resetFileInput(this);
        onWechatFile(file);
      });
    }

    const viewEl = document.getElementById('view');
    if (viewEl) {
      viewEl.addEventListener('pointerdown', function (event) {
        const target = event.target && event.target.closest ? event.target.closest('.day-date-btn') : null;
        if (!target || (event.button !== undefined && event.button !== 0)) return;
        state.dateSwipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
      });
      viewEl.addEventListener('pointerup', function (event) {
        const start = state.dateSwipe;
        state.dateSwipe = null;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        state.suppressDayPickerUntil = Date.now() + 500;
        changeDay(dx < 0 ? 1 : -1);
      });
      viewEl.addEventListener('pointercancel', function () {
        state.dateSwipe = null;
      });
    }

    if (window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = function () {
        if (store.getSettings().theme === 'auto') applyTheme('auto');
      };
      if (media.addEventListener) media.addEventListener('change', onChange);
      else if (media.addListener) media.addListener(onChange);
    }
  }

  /* ---------------- Service Worker ---------------- */

  function registerServiceWorker() {
    if (isTauri || window.DesktopBridge || window.AndroidBridge) return;
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {
        /* 局域网 http 或浏览器不支持时忽略 */
      });
    });
  }

  /* ---------------- 启动 ---------------- */

  async function init() {
    try {
      await store.init();
    } catch (err) {
      /* 存储初始化失败时仍以空账目启动，设置页会显示错误 */
    }
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1' && store.getEntries().length === 0) {
      store.seedSample();
    }
    state.month = core.currentMonth();
    state.selectedDate = core.todayStr();
    resetForm();
    state.route = parseRoute();
    if (state.route === 'add') state.focusAmount = true;
    bindEvents();
    refreshNotificationStatus();
    render();
    scheduleAutomationSync();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
