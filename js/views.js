/* 奶娃记账 · 视图渲染（返回 HTML 字符串） */
(function (root) {
  'use strict';

  const core = root.DKA.core;
  const charts = root.DKA.charts;
  const automation = root.DKA.automation;

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function softColor(hex) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || ''));
    if (!m) return 'rgba(148,163,184,.14)';
    const n = parseInt(m[1], 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',0.14)';
  }

  function catOf(catById, id) {
    return catById[id] || null;
  }

  function catName(catById, id) {
    const c = catOf(catById, id);
    return c ? c.name : '未分类';
  }

  function accountOf(accountById, id) {
    return (accountById && accountById[id]) || null;
  }

  function accountName(accountById, id) {
    const a = accountOf(accountById, id);
    return a ? a.name : '未指定账户';
  }

  function sourceLabel(entry) {
    if (!entry.source || entry.source.kind === 'manual' || entry.source.kind === 'import') return '';
    return entry.source.appName || '自动';
  }

  function monthNav(month) {
    return (
      '<div class="month-nav">' +
      '<button type="button" class="icon-btn" data-act="month-prev" aria-label="上个月">‹</button>' +
      '<button type="button" class="month-label" data-act="month-today" title="回到本月">' + esc(core.monthLabel(month)) + '</button>' +
      '<button type="button" class="icon-btn" data-act="month-next" aria-label="下个月">›</button>' +
      '</div>'
    );
  }

  function summaryGrid(sum) {
    return (
      '<div class="summary-grid">' +
      '<div class="stat"><span class="stat-label">支出</span><span class="stat-value expense">¥' + esc(core.formatCents(sum.expenseCents)) + '</span></div>' +
      '<div class="stat"><span class="stat-label">收入</span><span class="stat-value income">¥' + esc(core.formatCents(sum.incomeCents)) + '</span></div>' +
      '<div class="stat"><span class="stat-label">结余</span><span class="stat-value ' + (sum.balanceCents < 0 ? 'negative' : '') + '">¥' + esc(core.formatCents(sum.balanceCents)) + '</span></div>' +
      '</div>'
    );
  }

  function budgetBar(spentCents, budgetCents) {
    const bs = core.budgetStatus(spentCents, budgetCents);
    if (!bs.hasBudget) return '';
    const pct = Math.min(100, Math.round(bs.ratio * 100));
    const left = bs.over
      ? '已超出 ¥' + core.formatCents(bs.overCents)
      : '剩余 ¥' + core.formatCents(bs.remainingCents);
    return (
      '<div class="budget' + (bs.over ? ' over' : '') + '">' +
      '<div class="budget-row"><span class="budget-label">本月预算 ¥' + esc(core.formatCents(budgetCents)) + '</span>' +
      '<span class="budget-value">' + (bs.over ? '超支' : '已用 ' + pct + '%') + '</span></div>' +
      '<div class="bar"><span class="bar-fill' + (bs.over ? ' over' : '') + '" style="width:' + pct + '%"></span></div>' +
      '<div class="budget-sub">' + esc(left) + '</div>' +
      '</div>'
    );
  }

  function entryRow(entry, catById, accountById) {
    const transfer = entry.type === 'transfer';
    const cat = catOf(catById, entry.categoryId);
    const color = transfer ? '#64748b' : cat ? cat.color : '#94a3b8';
    const icon = transfer ? '⇄' : cat ? cat.icon : '❔';
    const name = transfer ? '转账' : cat ? cat.name : '未分类';
    const sign = entry.type === core.INCOME ? '+' : entry.type === core.EXPENSE ? '-' : '';
    const source = sourceLabel(entry);
    const accountObj = accountOf(accountById, entry.accountId);
    const account = transfer
      ? accountName(accountById, entry.fromAccountId) + ' → ' + accountName(accountById, entry.toAccountId)
      : accountObj && (accountObj.id !== 'cash' || source)
        ? accountObj.name
        : '';
    const time = entry.time && core.isValidTimeStr(entry.time) ? entry.time : '时间未记录';
    const meta = [time, account, entry.note].filter(Boolean).join(' · ');
    const badges =
      (source ? '<span class="source-badge">' + esc(source) + '</span>' : '') +
      (transfer ? '<span class="source-badge transfer-badge">转账</span>' : '');
    return (
      '<div class="entry-row' + (transfer ? ' transfer-row' : '') + '">' +
      '<button type="button" class="entry-hit" data-act="edit-entry" data-id="' + esc(entry.id) + '"' +
      ' aria-label="编辑 ' + esc(name) + ' ' + esc(entry.note || '') + '">' +
      '<span class="entry-emoji" style="background:' + softColor(color) + '">' + esc(icon) + '</span>' +
      '<span class="entry-main"><span class="entry-cat">' + esc(name) + badges + '</span>' +
      (meta ? '<span class="entry-note">' + esc(meta) + '</span>' : '') +
      '</span>' +
      '<span class="entry-amt ' + esc(entry.type) + '">' + sign + '¥' + esc(core.formatCents(entry.amountCents)) + '</span>' +
      '</button>' +
      '<button type="button" class="entry-del" data-act="del-entry" data-id="' + esc(entry.id) + '" aria-label="删除这笔">✕</button>' +
      '</div>'
    );
  }

  function bottomAddButton() {
    return (
      '<div class="list-add-wrap">' +
      '<button type="button" class="list-add" data-act="open-add">' +
      '<span class="list-add-plus" aria-hidden="true">＋</span>记一笔' +
      '</button>' +
      '</div>'
    );
  }

  function emptyState(icon, title, text, ctaHtml) {
    return (
      '<div class="empty">' +
      '<div class="empty-icon" aria-hidden="true">' + icon + '</div>' +
      '<h2 class="empty-title">' + esc(title) + '</h2>' +
      '<p class="empty-text">' + esc(text) + '</p>' +
      (ctaHtml || '') +
      '</div>'
    );
  }

  /* ---------------- 明细 ---------------- */

  function listHeader(ctx) {
    const view = ctx.listView === 'month' ? 'month' : 'day';
    return (
      '<div class="page-head list-head"><h1 class="page-title">明细</h1>' +
      '<div class="seg list-mode" role="group" aria-label="明细视图">' +
      '<button type="button" class="seg-btn' + (view === 'day' ? ' active' : '') + '" data-act="list-view" data-view="day">每天</button>' +
      '<button type="button" class="seg-btn' + (view === 'month' ? ' active' : '') + '" data-act="list-view" data-view="month">每月</button>' +
      '</div></div>'
    );
  }

  function listBanners(ctx, settings) {
    const pendingCount = ctx.pendingCount || 0;
    const pendingBanner = pendingCount
      ? '<button type="button" class="review-banner" data-act="open-review">' +
        '<span class="review-banner-icon">🔔</span>' +
        '<span class="review-banner-text"><b>' + pendingCount + ' 笔交易待确认</b><small>来自通知的自动识别结果</small></span>' +
        '<span class="review-banner-arrow">›</span></button>'
      : '';
    return pendingBanner;
  }

  function dayNav(date, today) {
    const label = core.relativeDayLabel(date, today);
    return (
      '<div class="day-nav">' +
      '<button type="button" class="day-date-btn" data-act="open-day-picker" aria-label="选择明细日期">' +
      '<span class="day-date-main">' + esc(date.replace(/-/g, '/')) + '</span>' +
      '<span class="day-date-sub">' + esc(label) + '</span>' +
      '</button>' +
      '<div class="day-nav-actions">' +
      (date === today ? '' : '<button type="button" class="chip" data-act="day-today">今天</button>') +
      '<button type="button" class="icon-btn" data-act="day-next" aria-label="后一天">›</button>' +
      '</div>' +
      '</div>'
    );
  }

  function renderDayView(ctx) {
    const entries = ctx.entries || [];
    const settings = ctx.settings;
    const catById = ctx.catById || {};
    const accountById = ctx.accountById || {};
    const today = ctx.today;
    const day = ctx.selectedDate || today;
    const dayEntries = core.sortEntries(
      entries.filter(function (e) {
        return e.date === day;
      })
    );
    const sum = core.summarize(dayEntries);
    const listHtml = dayEntries.length
      ? '<div class="day-list">' +
        dayEntries
          .map(function (e) {
            return entryRow(e, catById, accountById);
          })
          .join('') +
        '</div>'
      : emptyState(
          '📅',
          '这一天还没有账目',
          '补记一笔，或切换到「每月」查看整月。',
          '<button type="button" class="btn primary" data-act="add-for-day" data-date="' + esc(day) + '">记一笔</button>'
        );

    return (
      '<div class="page day-page">' +
      listHeader(ctx) +
      listBanners(ctx, settings) +
      dayNav(day, today) +
      summaryGrid(sum) +
      listHtml +
      (dayEntries.length ? bottomAddButton() : '') +
      '</div>'
    );
  }

  function renderList(ctx) {
    return (ctx.listView || 'day') === 'day' ? renderDayView(ctx) : renderMonthView(ctx);
  }

  function renderMonthView(ctx) {
    const entries = ctx.entries;
    const settings = ctx.settings;
    const catById = ctx.catById;
    const accountById = ctx.accountById || {};
    const month = ctx.month;
    const filters = ctx.filters;
    const today = ctx.today;
    const pendingCount = ctx.pendingCount || 0;

    const monthEntries = ctx.monthEntries || core.inMonth(entries, month);
    const visible = core.filterEntries(monthEntries, {
      month: month,
      type: filters.type,
      categoryId: filters.category,
      keyword: filters.keyword,
      categoryName: function (id) {
        return catName(catById, id);
      },
    });
    const sum = core.summarize(visible);
    const monthSum = core.summarize(monthEntries);
    const isFiltered =
      filters.type !== 'all' || filters.category !== 'all' || String(filters.keyword || '').trim() !== '';

    const cats = settings.categories.filter(function (c) {
      return filters.type === 'all' || c.type === filters.type;
    });
    const chips =
      '<div class="chips" role="group" aria-label="分类筛选">' +
      '<button type="button" class="chip' + (filters.category === 'all' ? ' active' : '') + '" data-act="filter-cat" data-cat="all">全部分类</button>' +
      cats
        .map(function (c) {
          return (
            '<button type="button" class="chip' + (filters.category === c.id ? ' active' : '') + '" data-act="filter-cat" data-cat="' +
            esc(c.id) + '"><span aria-hidden="true">' + esc(c.icon) + '</span> ' + esc(c.name) + '</button>'
          );
        })
        .join('') +
      '</div>';

    const groups = core.groupByDate(visible);
    let listHtml = '';
    if (groups.length === 0) {
      listHtml = isFiltered
        ? emptyState('🔍', '没有符合条件的账目', '换个关键词或分类试试。', '<button type="button" class="btn ghost" data-act="clear-filters">清除筛选</button>')
        : emptyState('🧾', '这个月还没有账目', '记第一笔，或在 Android 版开启自动记账。', '<a class="btn primary" href="#/add">记第一笔</a>');
    } else {
      listHtml = groups
        .map(function (g) {
          const isToday = g.date === today;
          return (
            '<section class="day-group">' +
            '<div class="day-head"><span class="day-title">' + esc(core.relativeDayLabel(g.date, today)) +
            (isToday ? '' : '') + '</span>' +
            '<span class="day-total">支出 ¥' + esc(core.formatCents(g.expenseCents)) +
            (g.incomeCents > 0 ? ' · 收入 ¥' + esc(core.formatCents(g.incomeCents)) : '') +
            '</span></div>' +
            g.entries
              .map(function (e) {
                return entryRow(e, catById, accountById);
              })
              .join('') +
            '</section>'
          );
        })
        .join('');
    }

    return (
      '<div class="page month-page">' +
      listHeader(ctx) +
      '<div class="list-month-nav">' + monthNav(month) + '</div>' +
      listBanners(ctx, settings) +
      summaryGrid(sum) +
      '<details class="filter-details"' + (isFiltered ? ' open' : '') + '>' +
      '<summary><span>筛选与搜索</span>' +
      (isFiltered ? '<em>已筛选 ' + sum.count + ' 笔</em>' : '<em>按收支 / 分类 / 关键词</em>') +
      '</summary>' +
      '<div class="filter-body">' +
      '<div class="filters">' +
      '<div class="seg" role="group" aria-label="收支筛选">' +
      ['all', 'expense', 'income']
        .map(function (t) {
          const label = t === 'all' ? '全部' : t === 'expense' ? '支出' : '收入';
          return '<button type="button" class="seg-btn' + (filters.type === t ? ' active' : '') + '" data-act="filter-type" data-type="' + t + '">' + label + '</button>';
        })
        .join('') +
      '</div>' +
      '<label class="search"><svg class="icon" aria-hidden="true"><use href="#i-search"></use></svg>' +
      '<input id="searchInput" type="search" placeholder="搜索备注或分类" value="' + esc(filters.keyword) + '" enterkeyhint="search" aria-label="搜索账目">' +
      '</label>' +
      '</div>' +
      chips +
      '</div></details>' +
      (isFiltered ? '<p class="filter-note">筛选结果 ' + sum.count + ' 笔</p>' : '') +
      listHtml +
      (groups.length ? bottomAddButton() : '') +
      '</div>'
    );
  }

  /* ---------------- 记账 ---------------- */

  function renderAdd(ctx) {
    const settings = ctx.settings;
    const catById = ctx.catById;
    const form = ctx.form;
    const editing = ctx.editingEntry;
    const today = ctx.today;
    const cats = settings.categories.filter(function (c) {
      return c.type === form.type;
    });
    const yesterday = core.shiftDate(today, -1);
    const selected = form.categoryId;

    return (
      '<div class="page page-add">' +
      '<div class="page-head"><h1 class="page-title">' + (editing ? '编辑账目' : '记一笔') + '</h1>' +
      '<button type="button" class="link-btn" data-act="cancel-edit">取消</button></div>' +
      '<form id="entryForm" class="card entry-form" novalidate>' +
      '<div class="seg seg-type" role="group" aria-label="收支类型">' +
      '<button type="button" class="seg-btn' + (form.type === 'expense' ? ' active' : '') + '" data-act="form-type" data-type="expense">支出</button>' +
      '<button type="button" class="seg-btn' + (form.type === 'income' ? ' active' : '') + '" data-act="form-type" data-type="income">收入</button>' +
      '</div>' +
      '<div class="amount-field">' +
      '<span class="currency" aria-hidden="true">¥</span>' +
      '<input id="amountInput" name="amount" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"' +
      ' placeholder="0.00" value="' + esc(form.amount) + '" aria-label="金额">' +
      '</div>' +
      '<p class="field-error" id="formError" role="alert" hidden></p>' +
      '<div class="field-block"><span class="field-label">分类</span>' +
      (cats.length
        ? '<div class="cat-grid" id="catGrid">' +
          cats
            .map(function (c) {
              const isActive = selected === c.id;
              return (
                '<button type="button" class="cat' + (isActive ? ' active' : '') + '" data-act="pick-cat" data-cat="' + esc(c.id) + '"' +
                ' style="--cat-color:' + esc(c.color) + ';--cat-soft:' + softColor(c.color) + '">' +
                '<span class="cat-icon" aria-hidden="true">' + esc(c.icon) + '</span>' +
                '<span class="cat-name">' + esc(c.name) + '</span>' +
                '</button>'
              );
            })
            .join('') +
          '</div>'
        : '<p class="field-hint">还没有分类，请到「设置 → 分类管理」添加。</p>') +
      '</div>' +
      '<label class="field-block"><span class="field-label">账户</span>' +
      '<select id="accountInput" name="account" class="input-select">' +
      settings.accounts
        .map(function (a) {
          return '<option value="' + esc(a.id) + '"' + (a.id === form.accountId ? ' selected' : '') + '>' + esc(a.icon) + ' ' + esc(a.name) + '</option>';
        })
        .join('') +
      '</select></label>' +
      '<div class="field-block"><span class="field-label">日期</span>' +
      '<div class="date-row">' +
      '<input id="dateInput" name="date" type="date" value="' + esc(form.date) + '" max="2999-12-31" aria-label="日期">' +
      '<div class="quick-dates">' +
      '<button type="button" class="chip' + (form.date === today ? ' active' : '') + '" data-act="quick-date" data-date="' + esc(today) + '">今天</button>' +
      '<button type="button" class="chip' + (form.date === yesterday ? ' active' : '') + '" data-act="quick-date" data-date="' + esc(yesterday) + '">昨天</button>' +
      '</div></div></div>' +
      '<label class="field-block"><span class="field-label">时间</span>' +
      '<input id="timeInput" name="time" type="time" value="' + esc(form.time || '') + '" class="input-time" aria-label="交易时间"></label>' +
      '<label class="field-block"><span class="field-label">备注</span>' +
      '<input id="noteInput" name="note" type="text" maxlength="100" placeholder="可选，例如：和朋友吃饭" value="' + esc(form.note) + '"></label>' +
      '<div class="form-actions">' +
      '<button type="submit" class="btn primary block">' + (editing ? '保存修改' : '保存') + '</button>' +
      '</div>' +
      '<p class="form-hint">数据只保存在本机，不会上传。</p>' +
      '</form>' +
      '</div>'
    );
  }

  /* ---------------- 日历 ---------------- */

  function renderCalendar(ctx) {
    const entries = ctx.entries;
    const settings = ctx.settings;
    const catById = ctx.catById;
    const accountById = ctx.accountById || {};
    const month = ctx.month;
    const today = ctx.today;
    const selected = ctx.selectedDate;
    const cells = core.calendarCells(month, settings.startOfWeek);
    const headers = core.weekdayHeaders(settings.startOfWeek);
    const monthEntries = ctx.monthEntries || core.inMonth(entries, month);
    const dayTotals = core.dailyTotals(monthEntries);
    let maxAbsNet = 0;
    Object.keys(dayTotals).forEach(function (d) {
      const t = dayTotals[d];
      maxAbsNet = Math.max(maxAbsNet, Math.abs(t.incomeCents - t.expenseCents));
    });

    const grid = cells
      .map(function (date) {
        if (!date) return '<div class="cal-cell cal-blank" aria-hidden="true"></div>';
        const t = dayTotals[date];
        const expense = t ? t.expenseCents : 0;
        const income = t ? t.incomeCents : 0;
        const net = income - expense;
        const absNet = Math.abs(net);
        const ratio = maxAbsNet > 0 ? absNet / maxAbsNet : 0;
        let level = 0;
        if (ratio > 0) level = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
        const classes = ['cal-cell'];
        if (date === today) classes.push('today');
        if (date === selected) classes.push('selected');
        if (level && net < 0) classes.push('heat-expense-' + level);
        if (level && net > 0) classes.push('heat-income-' + level);
        const hasEntries = !!t && (expense > 0 || income > 0);
        const amountText = absNet === 0 ? '0' : core.shortCents(absNet);
        const amtLabel = hasEntries ? (net > 0 ? '+' : net < 0 ? '-' : '') + amountText : '';
        const amtClass = net > 0 ? ' income' : net < 0 ? ' expense' : ' neutral';
        const title =
          core.dateLabel(date) +
          ' 支出 ¥' + core.formatCents(expense) +
          ' · 收入 ¥' + core.formatCents(income) +
          ' · 净额 ' + (net >= 0 ? '+' : '-') + '¥' + core.formatCents(absNet);
        return (
          '<button type="button" class="' + classes.join(' ') + '" data-act="pick-day" data-date="' + esc(date) + '" title="' + esc(title) + '">' +
          '<span class="cal-day">' + Number(date.slice(8, 10)) + '</span>' +
          '<span class="cal-amt' + amtClass + '">' + esc(amtLabel) + '</span>' +
          '</button>'
        );
      })
      .join('');

    const dayList = core.sortEntries(
      entries.filter(function (e) {
        return e.date === selected;
      })
    );
    const daySum = core.summarize(dayList);
    const detail =
      '<section class="card day-detail">' +
      '<div class="card-head"><div><h2 class="card-title">' + esc(core.relativeDayLabel(selected, today)) + '</h2>' +
      '<p class="card-sub">支出 ¥' + esc(core.formatCents(daySum.expenseCents)) + ' · 收入 ¥' + esc(core.formatCents(daySum.incomeCents)) + '</p></div>' +
      '<button type="button" class="btn ghost sm" data-act="add-for-day" data-date="' + esc(selected) + '">补记这天</button></div>' +
      (dayList.length
        ? dayList
            .map(function (e) {
              return entryRow(e, catById, accountById);
            })
            .join('')
        : '<p class="card-empty">这天还没有账目。</p>') +
      '</section>';

    return (
      '<div class="page">' +
      '<div class="page-head"><h1 class="page-title">日历</h1>' + monthNav(month) + '</div>' +
      '<div class="card cal-card">' +
      '<div class="cal-week">' +
      headers
        .map(function (h) {
          return '<span>' + esc(h) + '</span>';
        })
        .join('') +
      '</div>' +
      '<div class="cal-grid">' + grid + '</div>' +
      '<div class="cal-legend"><span class="expense"><i></i>净支出</span><span class="neutral"><i></i>持平</span><span class="income"><i></i>净收入</span></div>' +
      '<p class="cal-hint">颜色越深代表当天净收支越大；红色为净支出，绿色为净收入，越接近持平越浅。点击某天查看明细。</p>' +
      '</div>' +
      detail +
      '</div>'
    );
  }

  /* ---------------- 统计 ---------------- */

  function statsTypeToggle(type) {
    return (
      '<div class="seg stats-type-seg" role="group" aria-label="统计类型">' +
      '<button type="button" class="seg-btn' + (type === 'expense' ? ' active' : '') + '" data-act="stats-type" data-type="expense">支出</button>' +
      '<button type="button" class="seg-btn' + (type === 'income' ? ' active' : '') + '" data-act="stats-type" data-type="income">收入</button>' +
      '</div>'
    );
  }

  function statsHeader(ctx) {
    const mode = ctx.statsMode === 'year' ? 'year' : 'month';
    return (
      '<div class="page-head stats-head"><h1 class="page-title">统计</h1>' +
      '<div class="seg stats-mode-seg" role="group" aria-label="统计周期">' +
      '<button type="button" class="seg-btn' + (mode === 'month' ? ' active' : '') + '" data-act="stats-mode" data-mode="month">月</button>' +
      '<button type="button" class="seg-btn' + (mode === 'year' ? ' active' : '') + '" data-act="stats-mode" data-mode="year">年</button>' +
      '</div></div>' +
      (mode === 'year' ? yearNav(ctx.year) : monthNav(ctx.month))
    );
  }

  function yearNav(year) {
    return (
      '<div class="month-nav"><button type="button" class="icon-btn" data-act="year-prev" aria-label="上一年">‹</button>' +
      '<span class="month-label">' + esc(core.yearLabel(year)) + '</span>' +
      '<button type="button" class="icon-btn" data-act="year-next" aria-label="下一年">›</button></div>'
    );
  }

  function donutCard(items, total, type, scopeLabel) {
    const label = type === 'income' ? '收入' : '支出';
    const content = items.length
      ? '<div class="stats-donut-layout">' +
        '<div class="donut-wrap">' + charts.donutChart(items, total, { label: label }) + '</div>' +
        '<div class="donut-legend">' +
        items
          .map(function (it) {
            return (
              '<span class="donut-legend-item"><i style="background:' + esc(it.color) + '"></i>' +
              esc(it.icon) + ' ' + esc(it.name) + ' <em>' + Math.round(it.share * 100) + '%</em></span>'
            );
          })
          .join('') +
        '</div></div>'
      : emptyState('📊', '还没有' + label + '记录', '记录几笔之后，这里会出现' + label + '构成。', '<a class="btn ghost sm" href="#/add">记一笔</a>');

    return (
      '<section class="card stats-donut-card">' +
      '<div class="card-head"><div><h2 class="card-title">' + label + '构成</h2>' +
      '<span class="card-sub">' + esc(scopeLabel) + ' · ¥' + esc(core.formatCents(total)) + '</span></div>' +
      statsTypeToggle(type) +
      '</div>' + content + '</section>'
    );
  }

  function rankBars(items) {
    if (!items.length) return '';
    const max = items.reduce(function (m, it) {
      return Math.max(m, it.cents);
    }, 1);
    return (
      '<div class="rank-list">' +
      items
        .map(function (it) {
          const width = Math.max(2, Math.round((it.cents / max) * 100));
          return (
            '<div class="rank-row">' +
            '<div class="rank-meta"><span class="rank-name"><span class="cat-dot" style="background:' + esc(it.color) + '"></span>' +
            esc(it.icon) + ' ' + esc(it.name) + '</span>' +
            '<span class="rank-amt">¥' + esc(core.formatCents(it.cents)) + ' <em>' + Math.round(it.share * 100) + '%</em></span></div>' +
            '<div class="rank-track"><span class="rank-fill" style="width:' + width + '%;background:' + esc(it.color) + '"></span></div>' +
            '</div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function categoryRankCard(items, type, scopeLabel) {
    const label = type === 'income' ? '收入' : '支出';
    return (
      '<section class="card stats-rank-card">' +
      '<div class="card-head"><h2 class="card-title">' + label + '分类排行</h2>' +
      '<span class="card-sub">' + esc(scopeLabel) + ' · ' + items.length + ' 类</span></div>' +
      (items.length ? rankBars(items) : emptyState('📊', '还没有' + label + '记录', '这一年的账目还不足以形成排行。', '')) +
      '</section>'
    );
  }

  function monthlyNetRank(series) {
    const hasData = series.some(function (m) {
      return m.count > 0;
    });
    if (!hasData) {
      return emptyState('📈', '这一年还没有记录', '记录几笔之后，这里会出现 12 个月的净额排行。', '');
    }
    const sorted = series.slice().sort(function (a, b) {
      return b.netCents - a.netCents;
    });
    const maxAbs = sorted.reduce(function (m, item) {
      return Math.max(m, Math.abs(item.netCents));
    }, 1);
    return (
      '<div class="net-rank-list">' +
      sorted
        .map(function (m) {
          const abs = Math.abs(m.netCents);
          const width = Math.max(1, Math.round((abs / maxAbs) * 50));
          const positive = m.netCents > 0;
          const negative = m.netCents < 0;
          const bar = positive
            ? '<span class="net-rank-fill income" style="left:50%;width:' + width + '%"></span>'
            : negative
              ? '<span class="net-rank-fill expense" style="right:50%;width:' + width + '%"></span>'
              : '';
          return (
            '<div class="net-rank-row">' +
            '<span class="net-rank-month">' + esc(core.monthShortLabel(m.month)) + '</span>' +
            '<div class="net-rank-track"><span class="net-rank-zero"></span>' + bar + '</div>' +
            '<span class="net-rank-amt ' + (positive ? 'income' : negative ? 'expense' : 'neutral') + '">' +
            (positive ? '+' : negative ? '-' : '') + '¥' + esc(core.formatCents(abs)) +
            '</span></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function renderStats(ctx) {
    const entries = ctx.entries;
    const catById = ctx.catById || {};
    const mode = ctx.statsMode === 'year' ? 'year' : 'month';
    const type = ctx.statsType === 'income' ? 'income' : 'expense';
    const label = type === 'income' ? '收入' : '支出';

    function decorate(items) {
      return items.map(function (it) {
        const c = catOf(catById, it.categoryId);
        return {
          categoryId: it.categoryId,
          cents: it.cents,
          count: it.count,
          share: it.share,
          name: c ? c.name : '未分类',
          icon: c ? c.icon : '❔',
          color: c ? c.color : '#94a3b8',
        };
      });
    }

    if (mode === 'year') {
      const year = ctx.year || core.currentMonth().slice(0, 4);
      const yearEntries = core.inYear(entries, year);
      const totals = core.categoryTotals(yearEntries, type);
      const items = decorate(totals);
      const total = totals.reduce(function (sum, it) {
        return sum + it.cents;
      }, 0);
      const months = core.monthlyNetSeries(entries, year);
      return (
        '<div class="page stats-page">' +
        statsHeader(ctx) +
        donutCard(items, total, type, '本年') +
        categoryRankCard(items, type, '本年') +
        '<section class="card stats-month-rank">' +
        '<div class="card-head"><h2 class="card-title">12 个月净额排行</h2><span class="card-sub">收入 - 支出</span></div>' +
        monthlyNetRank(months) +
        '</section>' +
        '</div>'
      );
    }

    const month = ctx.month;
    const monthEntries = ctx.monthEntries || core.inMonth(entries, month);
    const totals = core.categoryTotals(monthEntries, type);
    const items = decorate(totals);
    const total = totals.reduce(function (sum, it) {
      return sum + it.cents;
    }, 0);
    const series = core.dailyNetSeries(entries, month);
    return (
      '<div class="page stats-page">' +
      statsHeader(ctx) +
      donutCard(items, total, type, '本月') +
      '<section class="card stats-line-card">' +
      '<div class="card-head"><h2 class="card-title">每日净额</h2>' +
      '<div class="chart-legend"><span><i class="dot income"></i>净收入</span><span><i class="dot expense"></i>净支出</span></div></div>' +
      charts.netLineChart(series) +
      '</section>' +
      '</div>'
    );
  }

  /* ---------------- 待确认 ---------------- */

  function renderReview(ctx) {
    const pending = ctx.pending || [];
    const catById = ctx.catById || {};
    const accountById = ctx.accountById || {};
    const eligible = pending.filter(function (p) {
      return p.parsed.type !== 'transfer' && !p.parsed.refund && p.parsed.accountId;
    });

    function timeLabel(p) {
      const ms = Number(p.postedAt);
      if (!ms) return core.dateLabel(p.parsed.date);
      const d = new Date(ms);
      return core.dateLabel(core.todayStr(d)) + ' ' + core.pad2(d.getHours()) + ':' + core.pad2(d.getMinutes());
    }

    const cards = pending
      .map(function (p) {
        const parsed = p.parsed;
        const isTransfer = parsed.type === 'transfer';
        const isIncome = parsed.type === 'income';
        const refund = !!parsed.refund;
        const account = accountOf(accountById, parsed.accountId);
        const category = catOf(catById, parsed.categoryId);
        const confidence = Math.round((parsed.confidence || 0) * 100);
        const confidenceClass = confidence >= 90 ? 'high' : confidence >= 70 ? 'mid' : 'low';
        const warnings = (parsed.warnings || []).slice(0, 3);
        return (
          '<article class="card review-card">' +
          '<div class="review-top"><div class="review-source">' +
          '<span class="source-pill">' + esc(p.appName || '通知') + '</span>' +
          '<span class="review-time">' + esc(timeLabel(p)) + '</span></div>' +
          '<span class="confidence ' + confidenceClass + '">' + confidence + '%</span></div>' +
          '<div class="review-main">' +
          '<span class="review-emoji">' + (isTransfer ? '⇄' : refund ? '↩️' : isIncome ? '⬇️' : '⬆️') + '</span>' +
          '<div class="review-info"><div class="review-amount ' + (isTransfer ? 'transfer' : isIncome ? 'income' : 'expense') + '">' +
          (isTransfer ? '转账' : isIncome ? '+' : '-') + '¥' + esc(core.formatCents(parsed.amountCents)) + '</div>' +
          '<div class="review-meta">' + esc(parsed.merchant || '未识别商户') +
          (refund ? ' · <span class="warn-text">退款</span>' : '') +
          (isTransfer ? ' · <span class="warn-text">疑似转账</span>' : '') + '</div>' +
          '<div class="review-detail">' + esc(account ? account.name : '账户未确定') + ' · ' + esc(category ? category.name : isTransfer ? '不计收支' : '未分类') + '</div>' +
          '</div></div>' +
          (warnings.length ? '<p class="review-warning">' + esc(warnings.join('；')) + '</p>' : '') +
          (p.text ? '<details class="raw-notice"><summary>原始通知</summary><p>' + esc((p.title ? p.title + '：' : '') + p.text) + '</p></details>' : '') +
          '<div class="review-actions">' +
          (isTransfer
            ? '<button type="button" class="btn primary sm" data-act="transfer-pending" data-id="' + esc(p.id) + '">设置转出/转入</button>'
            : parsed.accountId
              ? '<button type="button" class="btn primary sm" data-act="approve-pending" data-id="' + esc(p.id) + '">确认入账</button>'
              : '<button type="button" class="btn primary sm" data-act="edit-pending" data-id="' + esc(p.id) + '">选择账户</button>') +
          (!isTransfer ? '<button type="button" class="btn ghost sm" data-act="edit-pending" data-id="' + esc(p.id) + '">编辑</button>' : '') +
          (!isTransfer ? '<button type="button" class="btn ghost sm" data-act="transfer-pending" data-id="' + esc(p.id) + '">标记转账</button>' : '') +
          '<button type="button" class="btn ghost sm danger-text" data-act="ignore-pending" data-id="' + esc(p.id) + '">忽略</button>' +
          '</div></article>'
        );
      })
      .join('');

    return (
      '<div class="page">' +
      '<div class="page-head"><div><h1 class="page-title">待确认</h1>' +
      '<p class="card-sub">普通收支通知会直接入账；这里只保留转账、退款或账户不明的记录。</p></div>' +
      (eligible.length ? '<button type="button" class="btn ghost sm" data-act="bulk-approve">批量确认 ' + eligible.length + ' 笔</button>' : '') +
      '</div>' +
      (pending.length
        ? '<div class="review-list">' + cards + '</div>'
        : emptyState('✅', '没有待确认交易', '自动识别到的退款、转账或不确定交易会出现在这里。', '<a class="btn ghost" href="#/list">返回明细</a>')) +
      '</div>'
    );
  }

  /* ---------------- 通知记录 ---------------- */

  function renderNotificationLog(ctx) {
    const log = Array.isArray(ctx.notificationLog) ? ctx.notificationLog.slice().reverse() : [];
    const reasonLabels = {
      queued: '已入队',
      capture_disabled: '自动记账未开启',
      unknown_app: '非已知应用',
      ignored_word: '验证码/提醒',
      no_payment_word: '无支付关键词',
      no_amount: '无金额',
      empty_content: '无内容',
      own_app: '本应用通知',
      no_notification: '无通知对象',
      no_extras: '无通知内容',
      queue_failed: '入队失败',
      error: '解析异常',
      null_notification: '空通知',
      no_package: '无包名',
    };
    const reasonClass = function (reason) {
      if (reason === 'queued') return 'ok';
      if (reason === 'error' || reason === 'queue_failed') return 'error';
      return 'muted';
    };
    const timeLabel = function (ms) {
      const d = new Date(Number(ms));
      if (!Number.isFinite(d.getTime())) return '—';
      return core.todayStr(d) + ' ' + core.pad2(d.getHours()) + ':' + core.pad2(d.getMinutes());
    };
    const listHtml = log.length
      ? '<div class="notif-log-list">' +
        log
          .map(function (item) {
            const reason = item.reason || '';
            return (
              '<article class="notif-log-item">' +
              '<div class="notif-log-top"><span class="source-pill">' + esc(item.appName || '其他应用') + '</span>' +
              '<span class="notif-reason ' + reasonClass(reason) + '">' + esc(reasonLabels[reason] || reason || '未知') + '</span>' +
              '<span class="notif-log-time">' + esc(timeLabel(item.postedAt)) + '</span></div>' +
              '<div class="notif-log-title">' + esc(item.title || '（无标题）') + '</div>' +
              '<div class="notif-log-text">' + esc(item.text || '（无正文）') + '</div>' +
              '<div class="notif-log-meta">' + esc(item.packageName || '未知包名') +
              (item.matched ? ' · 匹配支付' : '') + (item.enqueued ? ' · 已入队' : '') + '</div>' +
              '</article>'
            );
          })
          .join('') +
        '</div>'
      : emptyState(
          ctx.android ? (ctx.notificationAccess === false ? '🔒' : '🔔') : '💻',
          ctx.android ? (ctx.notificationAccess === false ? '通知使用权未授予' : '还没有通知记录') : '仅 Android 安装版可用',
          ctx.android
            ? ctx.notificationAccess === false
              ? '请先到系统设置授予奶娃记账通知使用权。'
              : '让手机收到一条通知，再回来点「刷新」。如果这里一直为空，说明系统没有把通知交给监听服务。'
            : '通知记录需要 Android 通知监听服务。',
          ctx.android ? '<button type="button" class="btn ghost" data-act="refresh-notification-log">刷新</button>' : ''
        );

    return (
      '<div class="page">' +
      '<div class="page-head"><h1 class="page-title">通知记录</h1>' +
      '<a class="btn ghost sm" href="#/settings">返回设置</a></div>' +
      (ctx.android
        ? '<section class="card notif-log-card">' +
          '<div class="card-head"><div><h2 class="card-title">交给应用的通知</h2>' +
          '<span class="card-sub">最近 ' + log.length + ' 条 · 最多保留 200 条</span></div>' +
          '<div class="settings-actions">' +
          '<button type="button" class="btn ghost sm" data-act="refresh-notification-log">刷新</button>' +
          (log.length ? '<button type="button" class="btn ghost sm danger-text" data-act="clear-notification-log">清空</button>' : '') +
          '</div></div>' +
          '<p class="field-hint">这里记录所有交给通知监听服务的通知（包括未匹配支付的），仅保存在本机。若手机有通知但这里为空，说明系统没有把通知交给应用。</p>' +
          listHtml +
          '</section>'
        : '<section class="card">' + listHtml + '</section>') +
      '</div>'
    );
  }

  /* ---------------- 设置 ---------------- */

  function renderSettings(ctx) {
    const entries = ctx.entries;
    const settings = ctx.settings;
    const catById = ctx.catById;
    const storage = ctx.storage;
    const pending = ctx.pending || [];
    const automationSettings = settings.automation;
    const accountUsage = {};

    entries.forEach(function (e) {
      const ids = new Set([e.accountId, e.fromAccountId, e.toAccountId].filter(Boolean));
      ids.forEach(function (id) {
        accountUsage[id] = (accountUsage[id] || 0) + 1;
      });
    });
    pending.forEach(function (p) {
      if (p.parsed && p.parsed.accountId) accountUsage[p.parsed.accountId] = (accountUsage[p.parsed.accountId] || 0) + 1;
    });

    const counts = {};
    entries.forEach(function (e) {
      counts[e.categoryId] = (counts[e.categoryId] || 0) + 1;
    });

    function catGroup(type, label) {
      const cats = settings.categories.filter(function (c) {
        return c.type === type;
      });
      return (
        '<div class="cat-manage-group"><h3 class="section-title">' + label + '</h3>' +
        '<div class="cat-manage-list">' +
        cats
          .map(function (c) {
            return (
              '<div class="cat-manage-row">' +
              '<span class="entry-emoji" style="background:' + softColor(c.color) + '">' + esc(c.icon) + '</span>' +
              '<span class="cat-manage-name">' + esc(c.name) + '</span>' +
              '<span class="cat-manage-count">' + (counts[c.id] || 0) + ' 笔</span>' +
              '<button type="button" class="icon-btn sm" data-act="edit-cat" data-id="' + esc(c.id) + '" aria-label="编辑分类 ' + esc(c.name) + '">✎</button>' +
              '<button type="button" class="icon-btn sm danger" data-act="delete-cat" data-id="' + esc(c.id) + '" aria-label="删除分类 ' + esc(c.name) + '">🗑</button>' +
              '</div>'
            );
          })
          .join('') +
        '</div>' +
        '<button type="button" class="btn ghost sm" data-act="new-cat" data-type="' + type + '">＋ 新增' + label + '</button>' +
        '</div>'
      );
    }

    const budgetCatRows = settings.categories
      .filter(function (c) {
        return c.type === 'expense';
      })
      .map(function (c) {
        const val = settings.budgets.byCategory[c.id];
        return (
          '<div class="budget-input-row">' +
          '<span class="budget-input-name">' + esc(c.icon) + ' ' + esc(c.name) + '</span>' +
          '<span class="money-input sm"><span>¥</span>' +
          '<input type="number" min="0" step="0.01" inputmode="decimal" placeholder="不设"' +
          ' value="' + (val ? esc(core.centsToPlain(val)) : '') + '"' +
          ' data-budget="cat" data-cat="' + esc(c.id) + '" aria-label="' + esc(c.name) + '分类预算"></span>' +
          '</div>'
        );
      })
      .join('');

    const totalBudget = settings.budgets.totalCents;
    const sizeKb = storage.bytes / 1024;
    const sizeText =
      sizeKb >= 1024 ? (sizeKb / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(sizeKb)) + ' KB';
    const storageWhere = storage.mode === 'file' ? '应用数据文件' : '浏览器本地存储';
    const storageText = storage.ok
      ? storageWhere + ' · ' + entries.length + ' 笔账目' + (pending.length ? ' · 待确认 ' + pending.length : '') + ' · 约 ' + sizeText
      : storage.error || '本地存储不可用';

    const accountRows = settings.accounts
      .map(function (a) {
        const usage = accountUsage[a.id] || 0;
        return (
          '<div class="cat-manage-row">' +
          '<span class="entry-emoji" style="background:' + softColor(a.color) + '">' + esc(a.icon) + '</span>' +
          '<span class="cat-manage-name">' + esc(a.name) + (a.cardTail ? ' <small class="muted">尾号 ' + esc(a.cardTail) + '</small>' : '') + '</span>' +
          '<span class="cat-manage-count">' + usage + ' 条</span>' +
          '<button type="button" class="icon-btn sm" data-act="edit-account" data-id="' + esc(a.id) + '" aria-label="编辑账户 ' + esc(a.name) + '">✎</button>' +
          '<button type="button" class="icon-btn sm danger" data-act="delete-account" data-id="' + esc(a.id) + '" aria-label="删除账户 ' + esc(a.name) + '">🗑</button>' +
          '</div>'
        );
      })
      .join('');

    const captureStatus = ctx.captureStatus || {};
    const permissionKnown = ctx.notificationAccess !== null && ctx.notificationAccess !== undefined;
    const permissionOn = ctx.notificationAccess === true;
    const automationEnabled = !!automationSettings.enabled;
    const diagReasonLabels = {
      queued: '已进入本地队列',
      capture_disabled: '原生捕获开关未打开',
      unknown_app: '不在已知应用列表',
      ignored_word: '验证码/提醒类通知',
      no_payment_word: '没有支付/收支关键词',
      no_amount: '没有识别到金额',
      empty_content: '通知内容为空',
      own_app: '本应用自己的通知',
      no_package: '没有包名',
      no_notification: '没有通知对象',
      no_extras: '没有通知内容',
      queue_failed: '写入队列失败',
      error: '解析异常',
    };
    const diagReason = captureStatus.lastReason
      ? diagReasonLabels[captureStatus.lastReason] || captureStatus.lastReason
      : '还没有收到通知';
    const diagLastAt = Number(captureStatus.lastAt) > 0
      ? (function () {
          const d = new Date(Number(captureStatus.lastAt));
          return core.todayStr(d) + ' ' + core.pad2(d.getHours()) + ':' + core.pad2(d.getMinutes());
        })()
      : '—';
    const diagConnected = captureStatus.connected === true;
    const diagComponent = captureStatus.componentEnabled !== false;
    const diagKeepAlive = captureStatus.keepAliveRunning === true;
    const diagNotificationPermission = captureStatus.notificationPermission !== false;
    const diagCheckAt = Number(captureStatus.lastCheckAt) > 0
      ? (function () {
          const d = new Date(Number(captureStatus.lastCheckAt));
          return core.todayStr(d) + ' ' + core.pad2(d.getHours()) + ':' + core.pad2(d.getMinutes()) + ':' + core.pad2(d.getSeconds());
        })()
      : '—';
    const diagRebindAt = Number(captureStatus.lastRebindAt) > 0
      ? (function () {
          const d = new Date(Number(captureStatus.lastRebindAt));
          return core.todayStr(d) + ' ' + core.pad2(d.getHours()) + ':' + core.pad2(d.getMinutes()) + ':' + core.pad2(d.getSeconds());
        })()
      : '—';
    const diagDevice = [captureStatus.manufacturer, captureStatus.model, captureStatus.sdkInt ? 'API ' + captureStatus.sdkInt : '']
      .filter(Boolean)
      .join(' · ');
    const keepAliveStopLabels = {
      capture_disabled: '自动记账关闭，保活已停止',
      no_notification_access: '通知使用权未授予',
      start_foreground_failed: '前台通知启动失败',
      start_service_failed: '前台服务启动失败',
      destroyed: '前台服务已停止',
    };
    const diagKeepAliveStop = captureStatus.keepAliveStopReason
      ? keepAliveStopLabels[captureStatus.keepAliveStopReason] || captureStatus.keepAliveStopReason
      : '';
    const diagHtml =
      '<details class="diag-box" open><summary>通知诊断</summary>' +
      '<div class="diag-grid">' +
      '<div class="diag-item"><span>监听服务</span><b>' + (diagConnected ? '已连接' : automationEnabled ? '未连接' : '未启用') + '</b></div>' +
      '<div class="diag-item"><span>已看到通知</span><b>' + (Number(captureStatus.seen) || 0) + '</b></div>' +
      '<div class="diag-item"><span>匹配支付</span><b>' + (Number(captureStatus.matched) || 0) + '</b></div>' +
      '<div class="diag-item"><span>入队</span><b>' + (Number(captureStatus.enqueued) || 0) + '</b></div>' +
      '<div class="diag-item"><span>当前队列</span><b>' + (Number(captureStatus.count) || 0) + '</b></div>' +
      '<div class="diag-item"><span>最近事件</span><b>' + esc(diagReason) + '</b></div>' +
      '<div class="diag-item"><span>服务组件</span><b>' + (diagComponent ? '已启用' : '已禁用') + '</b></div>' +
      '<div class="diag-item"><span>后台保活</span><b>' + (diagKeepAlive ? '运行中' : '未运行') + '</b></div>' +
      '<div class="diag-item"><span>上次重绑</span><b>' + esc(diagRebindAt) + '</b></div>' +
      '<div class="diag-item"><span>上次检查</span><b>' + esc(diagCheckAt) + '</b></div>' +
      '</div>' +
      '<p class="field-hint">最近事件时间：' + esc(diagLastAt) + (captureStatus.dropped ? ' · 已丢弃 ' + (Number(captureStatus.dropped) || 0) + ' 条' : '') + (diagDevice ? ' · ' + esc(diagDevice) : '') + '</p>' +
      (!diagNotificationPermission
        ? '<div class="alert warn" role="alert">Android 13+ 的常驻通知权限未授予。后台保活仍可能运行，但通知栏看不到常驻通知；建议在应用设置里允许通知。</div>'
        : '') +
      (captureStatus.keepAliveError ? '<div class="alert warn" role="alert">后台保活错误：' + esc(captureStatus.keepAliveError) + '</div>' : '') +
      (diagKeepAliveStop && automationEnabled ? '<p class="field-hint">保活状态：' + esc(diagKeepAliveStop) + '</p>' : '') +
      (captureStatus.lastRebindError ? '<p class="field-hint">上次重绑错误：' + esc(captureStatus.lastRebindError) + '</p>' : '') +
      (!diagComponent ? '<div class="alert warn" role="alert">通知监听组件被系统禁用了，点「一键修复监听」尝试恢复。</div>' : '') +
      (automationEnabled && permissionOn && !diagConnected
        ? '<div class="alert warn" role="alert">通知监听服务没有连接。可先点「重新绑定监听」，仍不行就重启手机，并在系统设置里允许奶娃记账后台活动。</div>'
        : '') +
      (automationEnabled && permissionOn && !diagKeepAlive
        ? '<div class="alert warn" role="alert">后台保活没有运行。退出应用后系统可能杀掉监听；点「启动后台保活」，并在 Huawei 启动管理/电池设置中放行。</div>'
        : '') +
      (captureStatus.lastReason === 'capture_disabled'
        ? '<div class="alert warn" role="alert">原生捕获开关没有打开，请关闭再重新打开「自动记账」。</div>'
        : '') +
      '<div class="settings-actions">' +
      '<button type="button" class="btn ghost sm" data-act="refresh-capture-status">刷新状态</button>' +
      '<button type="button" class="btn ghost sm" data-act="force-rebind">重新绑定监听</button>' +
      '<button type="button" class="btn ghost sm" data-act="repair-listener">一键修复监听</button>' +
      (automationEnabled && permissionOn && !diagKeepAlive
        ? '<button type="button" class="btn ghost sm" data-act="start-keepalive">启动后台保活</button>'
        : '') +
      '<button type="button" class="btn ghost sm" data-act="open-app-settings">应用设置</button>' +
      '<button type="button" class="btn ghost sm" data-act="open-battery-settings">电池设置</button>' +
      (automationEnabled && permissionOn
        ? '<button type="button" class="btn ghost sm" data-act="inject-test-capture">生成测试通知</button>'
        : '') +
      '<button type="button" class="btn ghost sm" data-act="reset-diagnostics">重置诊断</button>' +
      '</div>' +
      '<p class="field-hint">「重新绑定监听」仅在未连接时建议使用；已连接时强制重绑会短暂中断，应用会二次确认。自动记账开启时会显示一条低优先级常驻通知用于后台保活，关闭自动记账后自动消失。「生成测试通知」会加入一条测试微信支付（¥25.80），用来确认解析和入账链路是否正常。</p>' +
      '<p class="field-hint">Huawei/荣耀还需在系统「应用启动管理」中把奶娃记账设为手动管理，允许自启动、关联启动、后台活动；否则系统仍可能杀掉保活服务。</p>' +
      '</details>';
    const automationSection = ctx.android
      ? '<section class="card">' +
        '<div class="card-head"><h2 class="card-title">自动记账</h2>' +
        '<span class="card-sub">Android 通知监听 · 纯本地</span></div>' +
        (!permissionOn ? '<div class="alert warn" role="alert">还没有授予通知使用权，自动记账无法工作。</div>' : '') +
        '<div class="toggle-row"><span><b>自动记账</b><small>捕获微信 / 支付宝 / 银行通知；开启后会显示低优先级常驻通知用于后台保活</small></span>' +
        '<button type="button" class="toggle' + (automationEnabled ? ' on' : '') + '" data-act="toggle-automation" aria-pressed="' + automationEnabled + '">' + (automationEnabled ? '已开启' : '已关闭') + '</button></div>' +
        '<div class="toggle-row"><span><b>通知直接入账</b><small>普通收入/支出直接进明细；转账、退款、账户不明仍待确认</small></span>' +
        '<button type="button" class="toggle' + (automationSettings.autoPostHighConfidence ? ' on' : '') + '" data-act="toggle-auto-post" aria-pressed="' + automationSettings.autoPostHighConfidence + '">' + (automationSettings.autoPostHighConfidence ? '已开启' : '已关闭') + '</button></div>' +
        '<div class="toggle-row"><span><b>扩展监听</b><small>默认只监听常见支付/银行应用；开启后只保存疑似交易通知</small></span>' +
        '<button type="button" class="toggle' + (automationSettings.captureAllApps ? ' on' : '') + '" data-act="toggle-capture-all" aria-pressed="' + automationSettings.captureAllApps + '">' + (automationSettings.captureAllApps ? '已开启' : '已关闭') + '</button></div>' +
        '<div class="settings-actions">' +
        '<button type="button" class="btn ghost sm" data-act="open-notification-settings">' + (permissionOn ? '管理通知使用权' : '去授予通知使用权') + '</button>' +
        '<button type="button" class="btn ghost sm" data-act="parse-test">解析测试</button>' +
        '<button type="button" class="btn ghost sm" data-act="open-notification-log">通知记录</button>' +
        (pending.length ? '<button type="button" class="btn ghost sm" data-act="open-review">查看待确认 ' + pending.length + ' 笔</button>' : '') +
        '<button type="button" class="btn ghost sm" data-act="clear-captures">清空原始通知</button>' +
        '</div>' +
        '<p class="field-hint">' +
        (permissionKnown ? (permissionOn ? '通知使用权已授予' : '通知使用权未授予') : '通知使用权状态未知') +
        (captureStatus.count ? ' · 队列 ' + captureStatus.count + ' 条' : '') +
        (captureStatus.dropped ? ' · 已丢弃 ' + captureStatus.dropped + ' 条' : '') +
        (pending.length ? ' · 待确认 ' + pending.length + ' 条' : '') +
        '</p>' +
        diagHtml +
        '<details class="budget-details"><summary>应用账户映射</summary><div class="budget-inputs">' +
        ['com.tencent.mm', 'com.eg.android.AlipayGphone', 'com.unionpay']
          .map(function (pkg) {
            const app = automation.KNOWN_APPS[pkg];
            const current = automationSettings.packageAccounts[pkg] || (app && app.accountId) || '';
            return (
              '<div class="budget-input-row"><span class="budget-input-name">' + esc(app ? app.name : pkg) + '</span>' +
              '<select class="input-select sm" data-package-account="' + esc(pkg) + '">' +
              settings.accounts
                .map(function (a) {
                  return '<option value="' + esc(a.id) + '"' + (a.id === current ? ' selected' : '') + '>' + esc(a.name) + '</option>';
                })
                .join('') +
              '</select></div>'
            );
          })
          .join('') +
        '</div></details>' +
        '</section>'
      : '<section class="card"><div class="card-head"><h2 class="card-title">自动记账</h2></div>' +
        '<p class="field-hint">自动记账只在 Android 安装版可用，通过系统通知监听实现；桌面端和网页端保持手动记账。</p>' +
        '<div class="settings-actions"><button type="button" class="btn ghost sm" data-act="parse-test">解析测试</button></div>' +
        '</section>';

    const accountSection = '<section class="card">' +
      '<div class="card-head"><h2 class="card-title">账户</h2><span class="card-sub">用于区分微信 / 支付宝 / 银行卡 / 现金</span></div>' +
      '<div class="cat-manage-list">' + accountRows + '</div>' +
      '<button type="button" class="btn ghost sm" data-act="new-account">＋ 新增账户</button>' +
      '<p class="field-hint">有记录的账户不能删除，可以改名；账户间转账不计入收支。</p>' +
      '</section>';

    const themes = [
      { id: 'auto', label: '跟随系统' },
      { id: 'light', label: '浅色' },
      { id: 'dark', label: '深色' },
    ];

    const uiStyles = (root.DKA.store && root.DKA.store.uiStyles) || [];
    const currentUiStyle =
      (root.DKA.store && root.DKA.store.defaultUiStyle) || 'cartoon-journal';
    const uiStyleCards = uiStyles
      .map(function (s) {
        const active = (settings.uiStyle || currentUiStyle) === s.id;
        return (
          '<button type="button" class="style-option' + (active ? ' active' : '') + '"' +
          ' data-act="set-ui-style" data-style="' + esc(s.id) + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '"' +
          ' aria-label="界面风格：' + esc(s.label) + '">' +
          '<span class="style-option-top">' +
          '<span class="style-swatches" aria-hidden="true">' +
          (s.swatches || [])
            .map(function (color) {
              return '<i style="background:' + esc(color) + '"></i>';
            })
            .join('') +
          '</span>' +
          '<span class="style-check" aria-hidden="true">✓</span>' +
          '</span>' +
          '<span class="style-preview" data-preview="' + esc(s.id) + '" aria-hidden="true">' +
          '<span class="style-preview-card">' +
          '<span class="style-preview-amt">¥ 28.00</span>' +
          '<span class="style-preview-line"></span>' +
          '<span class="style-preview-pill">记一笔</span>' +
          '</span>' +
          '</span>' +
          '<span class="style-option-name">' + esc(s.label) + '</span>' +
          '<span class="style-option-note">' + esc(s.note) + '</span>' +
          '</button>'
        );
      })
      .join('');

    return (
      '<div class="page">' +
      '<div class="page-head"><h1 class="page-title">设置</h1></div>' +
      (storage.ok ? '' : '<div class="alert warn" role="alert">' + esc(storage.error || '本地存储不可用') + ' 请尽快导出备份。</div>') +
      '<section class="card">' +
      '<div class="card-head"><h2 class="card-title">外观</h2></div>' +
      '<div class="seg seg-wide" role="group" aria-label="主题">' +
      themes
        .map(function (t) {
          return '<button type="button" class="seg-btn' + (settings.theme === t.id ? ' active' : '') + '" data-act="set-theme" data-theme="' + t.id + '">' + t.label + '</button>';
        })
        .join('') +
      '</div></section>' +
      '<section class="card ui-style-section">' +
      '<div class="card-head"><h2 class="card-title">界面风格</h2><span class="card-sub">与浅色 / 深色独立</span></div>' +
      '<div class="style-grid" role="radiogroup" aria-label="界面风格">' + uiStyleCards + '</div>' +
      '<p class="field-hint">只改变颜色、字体、圆角与纹理，不影响账目、通知和页面结构。</p>' +
      '</section>' +
      '<section class="card">' +
      '<div class="card-head"><h2 class="card-title">分类管理</h2><span class="card-sub">删除前可选择迁移账目</span></div>' +
      catGroup('expense', '支出分类') +
      catGroup('income', '收入分类') +
      '</section>' +
      accountSection +
      '<section class="card">' +
      '<div class="card-head"><h2 class="card-title">数据</h2></div>' +
      '<div class="btn-grid">' +
      '<button type="button" class="btn ghost" data-act="export-json">导出 JSON 备份</button>' +
      '<button type="button" class="btn ghost" data-act="import-json">导入 JSON 备份</button>' +
      '<button type="button" class="btn ghost" data-act="export-csv">导出 CSV 表格</button>' +
      '<button type="button" class="btn ghost" data-act="import-csv">导入 CSV 表格</button>' +
      '<button type="button" class="btn ghost" data-act="import-wechat">导入微信账单（xlsx）</button>' +
      '</div>' +
      '<p class="field-hint">微信账单只支持微信支付导出的 .xlsx；先预览再导入。支付宝账单暂不支持。建议导入前先导出 JSON 备份。</p>' +
      '<div class="btn-grid mt">' +
      '<button type="button" class="btn ghost danger" data-act="clear-all">清空所有账目</button>' +
      '</div>' +
      '</section>' +
      '</div>'
    );
  }

  root.DKA.views = {
    renderList: renderList,
    renderAdd: renderAdd,
    renderCalendar: renderCalendar,
    renderStats: renderStats,
    renderSettings: renderSettings,
    renderReview: renderReview,
    renderNotificationLog: renderNotificationLog,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
