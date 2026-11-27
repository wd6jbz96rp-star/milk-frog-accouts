/* 每日记账 · 内置分类预设 */
(function (root) {
  'use strict';

  const EXPENSE_DEFAULTS = [
    { id: 'food', name: '餐饮', icon: '🍜', color: '#f97316' },
    { id: 'transport', name: '交通', icon: '🚌', color: '#0ea5e9' },
    { id: 'shopping', name: '购物', icon: '🛍️', color: '#ec4899' },
    { id: 'home', name: '居家', icon: '🏠', color: '#8b5cf6' },
    { id: 'fun', name: '娱乐', icon: '🎮', color: '#14b8a6' },
    { id: 'medical', name: '医疗', icon: '💊', color: '#ef4444' },
    { id: 'study', name: '学习', icon: '📚', color: '#6366f1' },
    { id: 'social', name: '人情', icon: '🎁', color: '#f59e0b' },
    { id: 'other', name: '其他', icon: '📦', color: '#94a3b8' },
  ];

  const INCOME_DEFAULTS = [
    { id: 'salary', name: '工资', icon: '💼', color: '#0f9d70' },
    { id: 'bonus', name: '奖金', icon: '🧧', color: '#ef4444' },
    { id: 'invest', name: '理财', icon: '📈', color: '#0ea5e9' },
    { id: 'parttime', name: '兼职', icon: '🧑‍💻', color: '#8b5cf6' },
    { id: 'other-income', name: '其他', icon: '💰', color: '#64748b' },
  ];

  function defaultCategories() {
    return EXPENSE_DEFAULTS.map(function (c) {
      return { id: c.id, name: c.name, icon: c.icon, color: c.color, type: 'expense', builtin: true };
    }).concat(
      INCOME_DEFAULTS.map(function (c) {
        return { id: c.id, name: c.name, icon: c.icon, color: c.color, type: 'income', builtin: true };
      })
    );
  }

  root.DKA = root.DKA || {};
  root.DKA.defaultCategories = defaultCategories;
})(typeof globalThis !== 'undefined' ? globalThis : this);
