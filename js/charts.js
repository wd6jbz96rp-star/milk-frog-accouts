/* 奶娃记账 · 手写 SVG 图表（无第三方依赖） */
(function (root) {
  'use strict';

  const core = root.DKA.core;

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function niceMax(value) {
    if (!Number.isFinite(value) || value <= 0) return 10000;
    const exp = Math.floor(Math.log10(value));
    const base = Math.pow(10, exp);
    const n = value / base;
    let step;
    if (n <= 1) step = 1;
    else if (n <= 2) step = 2;
    else if (n <= 5) step = 5;
    else step = 10;
    return step * base;
  }

  function axisLabel(cents, topCents) {
    const yuan = cents / 100;
    if (topCents / 100 >= 10000) {
      if (yuan === 0) return '0';
      return (yuan / 10000).toFixed(1) + '万';
    }
    return String(Math.round(yuan));
  }

  /**
   * 近 N 个月收支双柱图
   * @param {Array<{month:string,incomeCents:number,expenseCents:number}>} months
   */
  function trendChart(months) {
    const W = 660;
    const H = 250;
    const pad = { top: 18, right: 14, bottom: 34, left: 48 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;
    const count = Math.max(1, months.length);
    const maxValue = Math.max(
      1,
      ...months.map(function (m) {
        return Math.max(m.incomeCents, m.expenseCents);
      })
    );
    const top = maxValue <= 1 ? 10000 : niceMax(maxValue);
    const groupW = innerW / count;
    const barW = Math.min(20, Math.max(8, groupW * 0.24));
    const gap = Math.min(6, barW * 0.35);

    const parts = [];
    parts.push(
      '<svg class="trend-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="近 ' + count + ' 个月收支趋势">'
    );

    // 网格与刻度
    const gridCount = 4;
    for (let i = 0; i <= gridCount; i += 1) {
      const value = (top * i) / gridCount;
      const y = pad.top + innerH - (innerH * i) / gridCount;
      parts.push(
        '<line x1="' + pad.left + '" y1="' + y + '" x2="' + (W - pad.right) + '" y2="' + y + '" class="chart-grid"' +
          (i === 0 ? ' data-axis="1"' : '') +
          '/>'
      );
      parts.push(
        '<text x="' + (pad.left - 8) + '" y="' + (y + 4) + '" text-anchor="end" class="chart-axis">' +
          esc(axisLabel(value, top)) +
          '</text>'
      );
    }

    if (maxValue <= 1) {
      parts.push(
        '<text x="' + (pad.left + innerW / 2) + '" y="' + (pad.top + innerH / 2) + '" text-anchor="middle" class="chart-empty">这段时间还没有记录</text>'
      );
    }

    months.forEach(function (m, i) {
      const centerX = pad.left + groupW * (i + 0.5);
      const baseY = pad.top + innerH;
      const expH = Math.max(m.expenseCents > 0 ? 2 : 0, (m.expenseCents / top) * innerH);
      const incH = Math.max(m.incomeCents > 0 ? 2 : 0, (m.incomeCents / top) * innerH);
      const expX = centerX - gap / 2 - barW;
      const incX = centerX + gap / 2;
      parts.push(
        '<rect x="' + expX + '" y="' + (baseY - expH) + '" width="' + barW + '" height="' + expH +
          '" rx="3" class="bar-expense"><title>' + esc(core.monthLabel(m.month) + ' 支出 ¥' + core.formatCents(m.expenseCents)) + '</title></rect>'
      );
      parts.push(
        '<rect x="' + incX + '" y="' + (baseY - incH) + '" width="' + barW + '" height="' + incH +
          '" rx="3" class="bar-income"><title>' + esc(core.monthLabel(m.month) + ' 收入 ¥' + core.formatCents(m.incomeCents)) + '</title></rect>'
      );
      parts.push(
        '<text x="' + centerX + '" y="' + (H - 12) + '" text-anchor="middle" class="chart-axis">' +
          esc(core.monthShortLabel(m.month)) +
          '</text>'
      );
    });

    parts.push('</svg>');
    return parts.join('');
  }

  /**
   * 分类占比环形图
   * @param {Array<{categoryId:string,cents:number,share:number,color?:string,name?:string}>} items
   * @param {number} totalCents
   */
  function donutChart(items, totalCents, opts) {
    const o = opts || {};
    const size = o.size || 168;
    const stroke = o.stroke || 22;
    const c = size / 2;
    const r = (size - stroke) / 2;
    const total = totalCents > 0 ? totalCents : 0;
    const parts = [];
    parts.push(
      '<svg class="donut" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-label="分类占比">'
    );
    parts.push(
      '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" class="donut-track" stroke-width="' + stroke + '"/>'
    );
    let acc = 0;
    if (total > 0) {
      items.forEach(function (it) {
        const pct = (it.cents / total) * 100;
        if (pct <= 0) return;
        parts.push(
          '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + esc(it.color || '#94a3b8') +
            '" stroke-width="' + stroke + '" stroke-dasharray="' + pct + ' ' + (100 - pct) + '" stroke-dashoffset="' + -acc +
            '" pathLength="100" transform="rotate(-90 ' + c + ' ' + c + ')"><title>' +
            esc((it.name || '未分类') + ' ¥' + core.formatCents(it.cents) + ' · ' + Math.round(it.share * 100) + '%') +
            '</title></circle>'
        );
        acc += pct;
      });
    }
    parts.push(
      '<text x="' + c + '" y="' + (c - 4) + '" text-anchor="middle" class="donut-label">' + esc(o.label || '支出') + '</text>'
    );
    parts.push(
      '<text x="' + c + '" y="' + (c + 18) + '" text-anchor="middle" class="donut-value">¥' + esc(core.formatCents(totalCents)) + '</text>'
    );
    parts.push('</svg>');
    return parts.join('');
  }

  /**
   * 单月每日净额折线图（收入 - 支出）
   * @param {Array<{date:string,netCents:number,incomeCents:number,expenseCents:number,count:number}>} series
   */
  function netLineChart(series) {
    const W = 660;
    const H = 236;
    const pad = { top: 18, right: 16, bottom: 32, left: 54 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;
    const items = Array.isArray(series) ? series : [];
    const n = Math.max(1, items.length);
    const maxAbs = items.reduce(function (max, item) {
      return Math.max(max, Math.abs(item.netCents || 0));
    }, 0);
    const top = maxAbs > 0 ? niceMax(maxAbs) : 10000;
    const zeroY = pad.top + innerH / 2;
    const y = function (net) {
      return zeroY - (Number(net || 0) / top) * (innerH / 2);
    };
    const x = function (i) {
      return n <= 1 ? pad.left + innerW / 2 : pad.left + (innerW * i) / (n - 1);
    };
    const short = function (cents) {
      const value = Math.abs(Number(cents) || 0);
      if (value === 0) return '0';
      return (cents > 0 ? '+' : '-') + core.shortCents(value);
    };
    const parts = [];
    parts.push(
      '<svg class="net-line-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每日净额折线图">'
    );

    for (let i = 0; i <= 4; i += 1) {
      const value = top - (top * i) / 2;
      const yy = y(value);
      parts.push(
        '<line x1="' + pad.left + '" y1="' + yy + '" x2="' + (W - pad.right) + '" y2="' + yy +
          '" class="chart-grid' + (i === 2 ? ' chart-zero' : '') + '"/>'
      );
      parts.push(
        '<text x="' + (pad.left - 8) + '" y="' + (yy + 4) + '" text-anchor="end" class="chart-axis">' +
          esc(short(value)) +
          '</text>'
      );
    }

    const hasData = items.some(function (item) {
      return item.count > 0;
    });
    if (!hasData) {
      parts.push(
        '<text x="' + (pad.left + innerW / 2) + '" y="' + (pad.top + innerH / 2) + '" text-anchor="middle" class="chart-empty">这个月还没有记录</text>'
      );
    }

    for (let i = 0; i < items.length - 1; i += 1) {
      const a = items[i];
      const b = items[i + 1];
      const mid = ((a.netCents || 0) + (b.netCents || 0)) / 2;
      const cls = mid > 0 ? 'line-income' : mid < 0 ? 'line-expense' : 'line-neutral';
      parts.push(
        '<line x1="' + x(i) + '" y1="' + y(a.netCents) + '" x2="' + x(i + 1) + '" y2="' + y(b.netCents) +
          '" class="net-line ' + cls + '"/>'
      );
    }

    items.forEach(function (item, i) {
      if (!item.count) return;
      const positive = (item.netCents || 0) > 0;
      const negative = (item.netCents || 0) < 0;
      parts.push(
        '<circle cx="' + x(i) + '" cy="' + y(item.netCents) + '" r="3.2" class="net-dot ' +
          (positive ? 'income' : negative ? 'expense' : 'neutral') + '"><title>' +
          esc(core.dateLabel(item.date) + ' 支出 ¥' + core.formatCents(item.expenseCents) + ' · 收入 ¥' +
            core.formatCents(item.incomeCents) + ' · 净额 ' + (item.netCents >= 0 ? '+' : '-') + '¥' +
            core.formatCents(Math.abs(item.netCents))) +
          '</title></circle>'
      );
    });

    const labelIndexes = new Set([0, 4, 9, 14, 19, 24, n - 1]);
    labelIndexes.forEach(function (i) {
      if (i < 0 || i >= n) return;
      const day = Number(String(items[i].date).slice(8, 10));
      parts.push(
        '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" class="chart-axis">' + day + '</text>'
      );
    });

    parts.push('</svg>');
    return parts.join('');
  }

  root.DKA.charts = {
    trendChart: trendChart,
    netLineChart: netLineChart,
    donutChart: donutChart,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
