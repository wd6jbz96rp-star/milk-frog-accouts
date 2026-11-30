# 统计页自由仪表盘：需求规格与验收矩阵

> **状态**：规格定稿（2026-12-01），只锁定决策与边界，未写实现、未产出 APK。
> **范围**：Android APK；桌面端已冻结。
> **来源**：wayfinder 地图 [#1「统计页自由仪表盘」](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/1) 及其 6 张子票（#2/#3/#4/#5/#6/#7）。
> **用途**：实现交接。决策细节以票内决议为准，本文做去重后的规格化汇总；文末有追溯表。

---

## 0. 一页结论

- 统计页从「月/年两套固定视图」改为**自由仪表盘**：用户可增删图表、每图自选**维度、指标、时间范围、图表类型**，全宽单列、长按拖拽排序，单一布局最多 12 张。
- 第一版 4 类图：**环形占比、折线趋势、竖向柱状、横向排行**；维度=分类/账户/日/月；指标=支出/收入/净额。
- 编辑采用 **B 即时式**：每次增删改/排序立即保存，「完成」只退出；删除给撤销 Toast；恢复默认二次确认后立即保存。
- 配置存本机 `settings.statsDashboard = { version: 1, charts }`，默认 4 张；空数组保持空；旧数据/旧备份自动降级。
- 技术：继续**手写 SVG**（复用/改造 `js/charts.js`）+ **SortableJS 1.15.7 本地 vendor**；不引 ECharts/Chart.js，不用 HTML5 原生 DnD。
- 5 套界面风格 × 3 主题只切 CSS token；用户分类/账户色走 `--cat-color` + 风格 `filter`；「其他」固定 `#94a3b8`。
- 验收：P0/P1 必过、P2 记录；分层用现有零依赖脚本；15 页 × 4 图视觉矩阵；8000 笔 × 12 图 <300ms；Android 真机必验。

---

## 1. 背景与目标

### 1.1 现状

统计页目前是两套固定视图：

- 月模式：环形图（支出/收入切换）+ 每日净额折线；
- 年模式：环形图 + 分类横向排行 + 12 个月净额排行；
- 页面级月/年切换与收支切换，`statsMode` 持久化、`statsType` 只在页面状态；
- 5 套界面风格（轻卡通手账、自然有机、macOS 毛玻璃、枯山水、手绘涂鸦）× 浅色/深色/跟随系统；
- 完全离线，Android WebView，零第三方运行时依赖（仅本地 vendor 的 SheetJS）。

固定视图回答不了一部分用户的真实问题：想同屏看不同时期、想按账户/日/月换指标、想删掉不关心的图。自由仪表盘把「问哪些问题、怎么呈现、谁排前面」交给用户。

### 1.2 目标

1. 用户能在统计页自定义一组统计图，每张图独立选择数据切片与呈现方式。
2. 编辑态可增删改、长按拖动排序、键盘排序、恢复默认；所有变更立即保存。
3. 默认体验不突兀：新装/升级后都是 4 张卡，旧数据不丢、旧备份可导入。
4. 4 类图在 5 套风格 × 3 主题、320–1280px 下都不溢出、不糊、不丢信息。
5. 保持完全离线；不引入图表库/构建链。

### 1.3 非目标 / Out of scope

- 多套仪表盘切换、布局分享/导入导出（只做单一布局）。
- 自定义起止日期、热力图/日历热力图、点击图表下钻到明细。
- 笔数、星期、面积图、堆叠柱状、双轴等扩展维度/类型。
- 每图按账户/分类筛选（v1 只做维度/指标/时间）。
- 「高级模式」一次性放开全部 48 种维度×指标×类型组合（v1 严格矩阵）。
- 账号/云同步（应用无账号体系）。
- 桌面端（已冻结）。

### 1.4 术语

| 术语 | 含义 |
| --- | --- |
| 统计图 | 统计页上一张可配置的图表卡片 |
| 仪表盘 | 统计页上按数组顺序排列的统计图集合 |
| 图表配置 | 一张图的 `{id,type,dimension,metric,range,anchor?,title?}` |
| 数据维度 | 分类 / 账户 / 日 / 月 |
| 指标 | 支出 / 收入 / 净额 |
| 时间范围 | 相对预设或指定历史月份/年份 |
| 净额 | 收入 − 支出，可为负 |
| 其他 | 环形 Top 8 之外的剩余项合计 |
| 恢复默认 | 用内置 4 张默认卡覆盖当前布局 |

---

## 2. 功能需求

### 2.1 用户故事 / 核心流程

1. **浏览**：打开统计页看到默认 4 张卡；每张卡显示标题、副标题（维度·指标·时间）、图表、图例/排行。
2. **自定义**：点右上角「自定义」进入编辑态；卡片出现描边、⠿ 手柄、✎ 编辑、× 删除；底部「添加图表」。
3. **新增**：底部抽屉选类型→维度→指标→时间→标题，实时预览；保存后追加到末尾。
4. **编辑**：点卡片或 ✎ 打开抽屉，预填当前配置；保存保持原位置。
5. **排序**：长按卡片 400ms 拖动；或聚焦 ⠿ 手柄用 ↑↓ 移动；松手立即保存。
6. **删除**：点 × 立即移除，6 秒内可撤销；不弹二次确认。
7. **恢复默认**：点「恢复默认」，确认后立即覆盖并保存。
8. **退出**：点「完成」只退出编辑态，不额外保存（因为已经即时保存）。
9. **空态**：删光后显示空仪表盘 + 添加第一张/恢复默认；有图但无数据时卡片保留，图表区显示紧凑空态。
10. **迁移/备份**：刷新、重启、导出/导入 JSON 后布局保持；旧设置/旧备份自动降级为默认 4 卡。

### 2.2 图表配置模型

```js
// settings.statsDashboard = { version: 1, charts: ChartConfig[] }
{
  id: 'chart_ab12cd',          // 唯一、稳定，≤64
  type: 'donut',               // donut | line | bar | rank
  dimension: 'category',       // category | account | day | month
  metric: 'expense',           // expense | income | net
  range: 'this-month',         // 见 2.4
  anchor: '2026-03',           // 仅 range=month/year 时必填
  title: ''                    // 空=自动；自定义 ≤20 字
}
```

| 字段 | 规则 |
| --- | --- |
| `id` | 必填、唯一、≤64；重复 id 保留第一条 |
| `type` | `donut` / `line` / `bar` / `rank` |
| `dimension` | `category` / `account` / `day` / `month` |
| `metric` | `expense` / `income` / `net`（净额=收入−支出） |
| `range` | `this-month` / `this-year` / `last-3m` / `last-6m` / `last-12m` / `all` / `month` / `year` |
| `anchor` | `YYYY-MM`（range=month）或 `YYYY`（range=year）；格式与真实日期合法 |
| `title` | 可选；trim 后 ≤20 字；空字符串回退自动标题 |

- 排序 = 数组顺序，**不设 `order` 字段**；拖拽/键盘移动直接改数组。
- 允许 0–12 张；允许完全重复的图（不做四元组去重）。
- 不加账户/分类筛选；不加 per-chart 视觉选项。

### 2.3 合法组合矩阵

**类型 × 维度 × 指标**

| 类型 | 分类 | 账户 | 日 | 月 |
| --- | --- | --- | --- | --- |
| 环形占比 | 支出/收入 | 支出/收入 | — | — |
| 折线趋势 | — | — | 支出/收入/净额 | 支出/收入/净额 |
| 竖向柱状 | — | — | 支出/收入/净额 | 支出/收入/净额 |
| 横向排行 | 支出/收入 | 支出/收入/净额 | 净额（Top 10） | 净额 |

- 分类×净额不出现：分类自带收支类型，混合净额没有意义。
- 账户可同时有收支，所以账户×净额允许（排行）。
- 日/月×环形、分类/账户×折线/柱状一律不出现。

**时间范围 × 组合**

| 组合 | 允许的时间范围 |
| --- | --- |
| 环形 / 排行（分类·账户） | 全部 8 种（含指定月/年） |
| 日 + 折线 | 本月、近3/6/12月、本年、指定月、指定年；**不含全部** |
| 日 + 柱状 | 本月、近3月、指定月；**不含**近6/12月、本年、指定年、全部 |
| 月 + 折线/柱状 | 近3/6/12月、本年、指定年、全部；**不含**本月、指定月 |
| 日 + 净额排行 | 全部 8 种，取净额 Top 10 个有记录的天 |
| 月 + 净额排行 | 近3/6/12月、本年、指定年、全部；不含本月、指定月；范围内所有月（含 0）都进排行 |

### 2.4 时间范围语义

| 范围 | 语义 |
| --- | --- |
| `this-month` | 当前自然月（渲染时动态） |
| `this-year` | 当前自然年 |
| `last-3m` / `last-6m` / `last-12m` | 含当前月的最近 N 个自然月 |
| `all` | 数据中最早到最晚的记录；月维度按最早月到最晚月；日线禁用 |
| `month` | `anchor` 指定的完整自然月 |
| `year` | `anchor` 指定的完整自然年 |

- 日/月时间桶**补 0**，保持时间轴连续；分类/账户只出现有记录的项。
- 「全部」按数据实际跨度，不强制拉到现在；闰年 2 月 29 天正常。
- 指定月份/年份允许未来日期；无数据走空态。
- 过去/未来日期不特殊裁剪；账户/分类不存在时按数据里的 id 兜底。

### 2.5 聚合与展示语义

- **转账**（`type=transfer`）不计入任何统计。
- **支出**：只汇总 `type=expense`；**收入**：只汇总 `type=income`；**净额** = 收入 − 支出。
- **分类**：按 `categoryId` 聚合；支出指标只出现支出分类，收入只出现收入分类；分类×净额不出现。
- **账户**：按 `accountId` 聚合；可算支出/收入/净额。
- **日/月**：按日期/月份桶聚合；补 0。
- **环形**：金额降序 Top 8 + 「其他」（剩余合计）；正好 8 项或剩余为 0 不显示「其他」；中心总额始终是全部合计。
- **排行**：分类/账户全量、按金额降序；净额按值降序（正数在前），不按绝对值；日净额 Top 10 个有记录的天；月净额范围内所有月（含 0）。
- **空数据**：卡片保留，图表区显示紧凑空态，不自动隐藏。
- **全零净额**：不算空；画零轴/零值行，并显示「本期收支相抵」。
- **12 张上限**：添加按钮在第 12 张后禁用；保存/加载导入截断到前 12 张。
- **重复配置**：允许；完全相同的四元组不去重。

### 2.6 默认仪表盘

```js
{
  version: 1,
  charts: [
    { id: 'dash-expense-donut', type: 'donut', dimension: 'category', metric: 'expense', range: 'this-month', title: '' },
    { id: 'dash-daily-net',     type: 'line',  dimension: 'day',      metric: 'net',     range: 'this-month', title: '' },
    { id: 'dash-category-rank', type: 'rank',  dimension: 'category', metric: 'expense', range: 'this-year',  title: '' },
    { id: 'dash-monthly-net',   type: 'rank',  dimension: 'month',    metric: 'net',     range: 'this-year',  title: '12 个月净额排行' }
  ]
}
```

- 固定默认 id（测试可复现）；新增图用 `uid()`。
- 第 1–3 张空标题走自动；第 4 张保留旧文案「12 个月净额排行」。
- 新装、旧用户升级、旧备份无布局时都用这套默认。

### 2.7 编辑与交互

**编辑态**

- 统计页右上角「自定义」进入；顶部「已自动保存」+「完成」；编辑条右侧「恢复默认」。
- 卡片：珊瑚色描边、⠿ 手柄、✎ 编辑、× 删除；点卡片任意非按钮区域也打开编辑抽屉。
- **B 即时式**：增删改/排序立即调 `setStatsDashboard` 持久化；「完成」只退出，**没有取消**。
- 最多 12 张；第 12 张后「添加图表」禁用并提示。
- 空仪表盘显示空态 +「添加第一张 / 恢复默认」；浏览态空仪表盘给「自定义」。

**排序（最终选择：长按卡片）**

- 按住卡片 **400ms** 进入拖动；进入前移动超过 **8px** 视为滚动，取消长按（滚动优先）。
- 进入后：锁滚动（`touch-action:none` + `touchmove` preventDefault）、卡片抬起半透明、实时让位、边缘自动滚动；松手立即保存并 Toast「已调整顺序」。
- 不设独立占位块：拖动中的卡片实时插入目标位置，落点就是最终顺序。
- **⠿ 手柄**保留：可聚焦；鼠标可拖；键盘聚焦后 ↑↓ 移动，`aria-live` 播报「已移动到第 N 位」，焦点跟随被移动的卡片。
- 按钮/操作区不触发拖动；编辑态禁用文本选择与长按上下文菜单。

**删除 / 恢复默认**

- 删除：不弹二次确认；移除后 6 秒 Toast「已移除「标题」· 撤销」，撤销恢复原位置。
- 恢复默认：二次确认「将丢弃当前自定义，恢复 4 张默认卡片？」→ 确认后立即覆盖并保存（与「完成」解耦；B 即时式没有取消编辑），不提供撤销。

**新增/编辑抽屉**

- 底部抽屉，最大 90vh；header「添加图表 / 编辑图表」+ ×；body 可滚动，footer 固定「取消 / 添加·保存」。
- **预览置顶**：紧凑 mock 图表 + 自动标题；改类型/维度/指标/时间/标题即时更新。
- 字段顺序：**类型 → 维度 → 指标 → 时间范围 →（指定月/年）→ 标题**；不合法的 chip 禁用并置灰；切换类型时若当前组合非法，重置为该类型默认值。
- 标题留空自动（≤20 字，实时字数）；指定月/年显示对应输入。
- 添加追加末尾；编辑保持原位置；12 张上限时禁用添加。

### 2.8 视觉规格

**四类图**

| 项 | 环形占比 | 折线趋势 | 竖向柱状 | 横向排行 |
| --- | --- | --- | --- | --- |
| 尺寸 | 168px；≤560px 132px | viewBox 320×180 | viewBox 320×180 | HTML 列表，全宽 |
| 坐标轴 | 无 | 4 条水平网格 + 零轴；x≤6 标签；y≤5 标签 | 同折线；净额零轴居中 | 无 |
| 标记 | 扇区 + 中心总额 | 线 2.4px；点仅 ≤31 个时显示 | 柱宽 ≥2px；≤31 根留 2px 缝，>31 根无缝 | 条高 8px，行高 26px |
| 标签 | 中心：指标+总额；图例：名称+占比 | 不标每点数值；y 轴 + `<title>` | 不标每柱数值；y 轴 + `<title>` | 分类/账户：金额+占比；净额：带符号金额 |
| 图例 | 单列 9 项（Top 8+其他），行高 18px，11px | 仅净额显示「净收入/净支出」两点；单序列不显示 | 同折线 | 无图例；净额正负色 |
| 空态 | 卡片保留 + 紧凑空态 | 同 | 同 | 同 |

- 环形「其他」：`#94a3b8`、无分类图标、不参与风格 filter；中心总额为全部合计。
- 排行：分类/账户支出收入用 `.rank-*`（dot + icon + 名称 + 金额 + 占比）；日/月/账户净额用中心零轴 `.net-rank-*`（正右绿、负左红、金额带符号、无占比）；全量不截断，页面滚动。
- 空态：32px 图标、13px「这段时间还没有记录」、11px「记一笔后这里会出现图表」、12px primary「记一笔」；`--surface-2` 底 + 虚线 `--border`，不画坐标轴。
- 全零：折线画零轴线、柱状画零轴基线、排行保留全 0 行；下方 11px muted「本期收支相抵」。
- 320px：图例单列、名称单行省略、占比右对齐；排行名称省略；轴标签最多 6 个，不横向溢出。

**颜色与风格**

- 主题色全部 token：`--border`（网格）、`--muted`（轴/副标题/空态）、`--surface-2`（轨道/空态底）、`--expense`/`--income`（收支/正负）、`--text`（数值）。
- 分类/账户色通过 `--cat-color` 自定义属性传入；CSS 用 `stroke/background: var(--cat-color)`；不再写 inline 原始色值。
- 「其他」固定 `#94a3b8`，不参与 filter。
- 5 风格只对用户色做 filter：

| 风格 | 用户色 filter |
| --- | --- |
| 轻卡通手账 | 无 |
| 自然有机 | `saturate(.82) sepia(.06)` |
| macOS 毛玻璃 | `saturate(.85)` |
| 枯山水 | `saturate(.55)` |
| 手绘涂鸦 | `saturate(1.05)` |

- filter 只作用于 `.donut-slice:not(.other)`、`.donut-legend-item:not(.other) i`、`.rank-fill.cat`、`.cat-dot`；支出/收入/净额 token 色不再叠 filter。
- 3 主题（浅色/深色/跟随系统）只切 token；`auto` 走现有 `prefers-color-scheme`；不做图表专属 per-theme 规则。
- 不做每风格专属几何（手绘虚线轴、枯山水留白等一律不做）；风格差异来自卡片/字体/颜色 token。

### 2.9 持久化、迁移与备份

**存储**

```js
settings.statsDashboard = { version: 1, charts: ChartConfig[] }
```

- `settings.version` 保持 2；布局版本自包含，未来只迁移这个字段。
- `defaultSettings()` 提供默认 4 卡；`sanitizeSettings` 调用纯函数校验。

**sanitize 规则**

| 输入 | 结果 |
| --- | --- |
| 字段缺省 / 非对象 / `version ≠ 1` / `charts` 非数组 | 默认 4 卡 |
| `charts: []` | 空仪表盘（尊重删光） |
| 部分条目非法 | 丢弃非法，保留合法 |
| 全部条目非法 | 空仪表盘 |
| 合法条目 >12 | 保留前 12 张 |
| 重复 `id` | 保留第一条 |

- 单条严格按 2.2/2.3 校验；`anchor` 仅在 month/year 时必填且合法；标题 trim 后 ≤20；非字符串回退自动。
- 未知版本回默认，不猜未来结构。

**迁移**

- 新装：默认 4 卡。
- 老用户升级：`statsMode`/`statsType` 不再参与渲染，统一默认 4 卡；`statsMode` 若已存在保留只读，不删不写；`statsType` 本来就没持久化。
- 旧备份 + 覆盖导入：有 settings 但无 `statsDashboard` → 默认 4 卡；完全无 settings → 保留当前布局。
- 新备份 + 覆盖导入：按备份布局恢复；损坏按 sanitize 降级。
- 合并导入：完全不动当前布局（只按现有逻辑合并账目/分类/账户/自动化）。

**备份 / 恢复默认**

- `exportBackup()` 整包导出 settings，布局自动随备份走，不新增顶层字段。
- 覆盖导入走 `sanitizeSettings`；合并导入不碰布局。
- 恢复默认：二次确认后立即用默认 4 卡覆盖并保存（B 即时式没有取消编辑）；与「完成」解耦，不提供撤销。

**代码位置**

- 纯校验：`core.sanitizeStatsDashboard(raw, defaults)` + `core.sanitizeChartConfig(c)`，放 `js/core.js`。
- 默认值与读写：`store.defaultStatsDashboard()` / `getStatsDashboard()` / `setStatsDashboard(charts)` / `resetStatsDashboard()`，放 `js/store.js`。
- `store.sanitizeSettings` 调 core 纯函数；`setStatsMode` 不再被调用，可删除；`settings.statsMode` 字段保留只读。

### 2.10 无障碍

- 所有 SVG 加 `role="img"`、`aria-label` 和逐项 `<title>`；排行是 HTML 列表，金额文本可读。
- 拖拽的键盘替代：⠿ 手柄可聚焦，↑↓ 移动，`aria-live` 播报位置，焦点跟随。
- 不用已废弃的 `aria-grabbed` / `aria-dropeffect`；卡片容器可用 `role="list"` / 卡片 `role="listitem"` 或 `aria-posinset/aria-setsize`。
- 焦点可见、触控目标可用；5 风格 × 3 主题下对比度可读。

### 2.11 性能

- 8000 笔 × 12 图：桌面 headless 切统计页中位数 **<300ms**；Android 真机首屏无明显卡顿。
- 12 图全量重绘是否局部更新由实测决定；不达标先优化聚合/缓存/渲染分片，不降验收线。

---

## 3. 技术方案（实现参考）

### 3.1 图表渲染

- **继续手写 SVG**，复用 `js/charts.js`；零新增运行时图表依赖。
- `trendChart`（`js/charts.js:39`）是**死代码**：全仓库只有定义与导出，无调用。把它参数化为通用 `barChart({items, series, showZeroLine})`，竖向柱状直接落地（约 60–90 行）。
- `netLineChart` 是净额专用（零轴中线、正负分色）；抽出 `lineChart` 内核，保留 `netLineChart` 薄包装，避免动旧调用（约 40–60 行）。
- `donutChart` 只扩参；横向排行**保持 `rankBars` 的 HTML 实现**（文本走正常 CSS 排版，5 套风格字体直接生效，读屏天然可读）。
- 新图只挂 class，不写 inline 主题色；分类色走 `--cat-color`。
- 每图 `role="img"` + `aria-label` + 逐条 `<title>`。
- 不引 ECharts/Chart.js：ECharts 全量 1.12 MB/gzip 369 KB、Chart.js 208 KB/gzip 72 KB；主题要 JS 映射，Chart.js 纯 Canvas 无法 CSS 定制且读屏不可见；本仓库无打包器。

### 3.2 拖拽

- **SortableJS 1.15.7 本地 vendor**（MIT，45,478 B / gzip 15,088 B，零依赖），`js/vendor/sortable.min.js` + `sortable.LICENSE`。
- 不用 HTML5 原生 DnD：Android WebView 触摸下不可靠，SortableJS 自己都把 Android 排除出 `nativeDraggable`；其 Pointer 路径是事实标准。
- **注意与 #6 研究示例的差异**：#6 的示例用 `handle` 限制拖拽入口；#4 最终改为「长按卡片」。因此最终不设 `handle` 限制，改用 `delay:400` + `touchStartThreshold:8` + `filter` 按钮；⠿ 手柄保留为键盘焦点入口（鼠标也可按住拖动）。
- 配置要点（实现参考）：

```js
Sortable.create(listEl, {
  delay: 400,                     // 长按 400ms
  delayOnTouchOnly: false,        // 触摸/鼠标一致长按（与原型一致）
  touchStartThreshold: 8,         // 进入前移动 8px 视为滚动
  filter: '.icon-btn, .card-actions button',
  preventOnFilter: false,
  forceFallback: true,
  fallbackOnBody: true,
  fallbackTolerance: 4,
  animation: 150,
  ghostClass: 'is-ghost',
  chosenClass: 'is-chosen',
  dragClass: 'is-drag',
  onEnd: saveOrder
});
```

- CSS 必须补：`.chart-card { touch-action: pan-y; }`、`.chart-card-grip { touch-action: none; }`；拖拽进行中由 Sortable 全局拦截 `touchmove`，滚动由 AutoScroll 接管。
- 拖拽态用 class + token，5 风格 × 3 主题自动继承；`fallbackOnBody` 的 ghost 可能拿不到卡片圆角/阴影，接受「半透明 ghost」或手动复制风格类。
- 无障碍必须自补：把手按钮、键盘 ↑↓、`aria-live`、`role=list/listitem`；SortableJS 没有任何内置 aria/键盘支持。

### 3.3 主题 / 5 风格

- `styles.css` 已有 token 驱动：`.chart-grid→var(--border)`、`.chart-axis→var(--muted)`、`.bar-expense→var(--expense)`、`.donut-track→var(--surface-2)`、`.donut-value→var(--text)`、`.net-line.line-income→var(--income)` 等。
- 5 风格覆盖块：自然 `:3956`、macOS `:4201`、枯山水 `:4432`、手绘 `:4685`；默认轻卡通无 `data-style` 覆盖块。
- 3 主题：`:root` 浅色、`html[data-theme='dark']`、`@media (prefers-color-scheme: dark) html[data-theme='auto']`。
- 分类色 filter 现有选择器在 `styles.css:5009`–`:5035`；按 2.8 改为只作用用户色，并加入新类。
- 新 HTML 类清单：

| 类别 | 类名 |
| --- | --- |
| 卡片根 | `.chart-card`、`.chart-donut`/`.chart-line`/`.chart-bar`/`.chart-rank` |
| 环形 | `.donut`、`.donut-slice`、`.donut-slice.other`、`.donut-track`、`.donut-label`、`.donut-value`、`.donut-legend`、`.donut-legend-item`、`.donut-legend-item.other` |
| 折线 | `.line-chart`、`.line-series`、`.line-dot`、`.chart-grid`、`.chart-axis`、`.chart-zero` |
| 柱状 | `.bar-chart`、`.bar`（`.expense/.income/.positive/.negative`）、`.bar-zero` |
| 排行 | `.rank-list/.rank-row/.rank-meta/.rank-name/.rank-amt/.rank-track/.rank-fill.cat`、`.net-rank-*` |
| 空态 | `.chart-empty-state`（HTML 空态，区别于现有 SVG `.chart-empty`） |
| 图例 | `.chart-legend`、`.dot` |

### 3.4 本地 vendor / 离线

| 动作 | 具体 |
| --- | --- |
| 文件 | `js/vendor/sortable.min.js`（保留上游 banner 或补一行版权）；`js/vendor/sortable.LICENSE`（MIT 全文 + 版权行） |
| 页面 | `index.html` 在 `js/app.js` 之前加 `<script src="./js/vendor/sortable.min.js"></script>` |
| SW | `sw.js` 的 `ASSETS` 加 `./js/vendor/sortable.min.js`，`CACHE` 从 `dka-shell-v10` 递增（如 v11） |
| README | 说明节补一行（与 SheetJS 同格式） |
| Android | `tools/sync-assets.mjs` 整目录复制 `js/`，无需改；`check-android-sync` 断言 vendor 进 assets |
| 运行时 | 不发网络请求；无 CDN |

### 3.5 代码触点

| 文件 | 改动 |
| --- | --- |
| `js/core.js` | 新增 `sanitizeStatsDashboard` / `sanitizeChartConfig`（纯函数） |
| `js/store.js` | `defaultStatsDashboard` / `get/set/resetStatsDashboard`；`sanitizeSettings` 接入；`settings.statsMode` 只读 |
| `js/charts.js` | 参数化 `barChart`；抽 `lineChart`；`donutChart` 扩参；保持 `rankBars` HTML |
| `js/views.js` | `renderStats` 改为仪表盘；新卡片/空态/图例/排行渲染 |
| `js/app.js` | 进入/退出编辑、拖拽/键盘/删除撤销/恢复默认、抽屉表单/预览/校验 |
| `styles.css` | 新图表类、filter 选择器、320/390 细节 |
| `index.html` / `sw.js` | 引入并缓存 SortableJS；SW 版本递增 |
| `tests/core.test.js` | sanitize/矩阵/聚合单测 |
| `tests/ui-style.test.js` | filter/无 inline 主题色/类存在断言 |
| `tests/fixtures/stats-dashboard.json` | 新增固定 fixture |
| `tools/check-flows.mjs` | 编辑/长按/键盘/抽屉/备份/迁移流程 |
| `tools/check-ui.mjs` | 15 页 × 4 图视觉矩阵、320/768/1280、离线 |
| `tools/perf.mjs` | 8000 笔 × 12 图测量 |
| `tools/check-android-sync.mjs` | 断言 SortableJS 进 Android assets |

### 3.6 实现顺序建议

1. **P0 地基**：配置模型/sanitize + 存储/迁移 + 4 类图渲染 + 默认 4 卡 + 持久化/备份。
2. **P1 体验**：编辑态/抽屉/长按/键盘/删除撤销/恢复默认 + 5×3 视觉 + 空态/全零。
3. **P1 收口**：性能、Android 真机、回归、无障碍。
4. **P2**：1280 润色、文案、截图归档、README/TASKS 计数。

---

## 4. 验收标准与测试矩阵

### 4.0 矩阵维度

| 维度 | 取值 | 覆盖方式 |
| --- | --- | --- |
| 图表类型 | 环形 / 折线 / 柱状 / 排行 | 4 类图同页，15 页视觉矩阵 |
| 数据维度 | 分类 / 账户 / 日 / 月 | 配置矩阵表驱动 + 代表渲染 |
| 指标 | 支出 / 收入 / 净额 | 配置矩阵 + 聚合单测 |
| 时间范围 | 8 种（相对 + 指定月/年） | 配置矩阵 + 边界单测 |
| 风格 | 5 套 | 15 页视觉矩阵 |
| 主题 | 浅色 / 深色 / 跟随系统 | 15 页视觉矩阵 |
| 宽度 | 320 / 390 / 768 / 1280 | 溢出断言 + 截图 |
| 数据状态 | 空 / 单条 / 负净额 / 全零 / 混合正负 | fixture + 单测/截图 |
| 优先级 | P0 / P1 / P2 | 发布门 |

> 不做 4×4×3×8×5×3 的笛卡尔积全跑：配置矩阵用表驱动穷举，视觉用 15 页 × 4 图，数据状态与宽度做边界抽查。

### 4.1 分层与文件

| 层 | 工具 | 覆盖 | 文件 |
| --- | --- | --- | --- |
| 单元 | `node --test` | 配置矩阵、sanitize、聚合、filter/静态断言 | `tests/core.test.js`、`tests/ui-style.test.js` |
| 浏览器流程 | `tools/check-flows.mjs`（Chrome CDP） | 编辑/抽屉/长按/键盘/删除撤销/恢复默认/持久化/备份/迁移 | `tools/check-flows.mjs` |
| UI/视觉 | `tools/check-ui.mjs` | 5 风格×3 主题×4 类图、320/390/768/1280、离线 | `tools/check-ui.mjs` |
| 性能 | `tools/perf.mjs` | 8000 笔×12 图渲染 | `tools/perf.mjs` |
| Android | `check-android-sync` + 真机清单 | 资源同步、APK、长按/离线/5 风格 | `tools/check-android-sync.mjs` + 手工 |
| 数据 | 新增 fixture | 多月份/分类/账户/转账/负净额/全零/空 | `tests/fixtures/stats-dashboard.json` |

不新增 npm 依赖；不引入 Playwright / pixel diff。

### 4.2 P0（必须全过）

- **P0-1 配置矩阵**：表驱动穷举所有合法 `type×dimension×metric×range`；非法组合被抽屉禁用、sanitize 丢弃；anchor 格式/真实月份；标题 trim/≤20/自动；重复 id 保留第一条；>12 截断。
- **P0-2 聚合语义**：支出/收入/净额；转账排除；分类/账户/日/月；时间桶补 0；环形 Top 8+其他（正好 8 / 剩余 0 的边界）；排行全量；净额降序；日净额 Top 10。
- **P0-3 时间范围**：本月/本年/近3/6/12月/全部/指定月/指定年；闰年 2 月 29 天；空区间；未来日期；跨年。
- **P0-4 持久化**：刷新/重启保持；localStorage 与文件存储；默认 4 卡；空数组保持空；未知版本回默认；部分非法保留其余；全非法空；超 12 截断；旧 settings 无 dashboard 回默认。
- **P0-5 备份**：导出含布局；覆盖导入恢复；合并导入保留当前；旧备份（有 settings 无 dashboard）→默认 4；无 settings→保留当前；损坏配置降级。
- **P0-6 离线**：SortableJS 本地 vendor 进 `sw.js` 缓存与 Android assets；无网络请求/CDN；断网刷新可用。
- **P0-7 核心 CRUD**：新增/编辑/删除撤销/恢复默认/完成；页面无 JS 异常；无数据丢失。
- **P0-8 默认仪表盘**：4 张卡配置、顺序、标题（第 4 张「12 个月净额排行」）。

### 4.3 P1（必须全过）

- **P1-1 四类图**：合法组合全部能渲染；空/全零/负净额/混合正负；y 轴、零轴、图例、`<title>`。
- **P1-2 视觉矩阵**：15 页（5 风格×3 主题）每页同时放环形/折线/柱状/排行 4 张卡；390 截图；320 抽查 5 风格浅色 + 1 深色；768/1280 无溢出；图例 9 项、排行全量、轴标签 ≤6、其他 #94a3b8、filter 值正确、无 inline 主题色。
- **P1-3 交互**：B 即时式；长按 400ms/8px 取消/锁滚动/实时让位；⠿ 键盘 ↑↓ + `aria-live`；删除撤销 6 秒；恢复默认二次确认；抽屉预览置顶/字段顺序/非法组合禁用/类型切换重置/12 张禁用；空仪表盘。
- **P1-4 无障碍**：SVG `role="img"`/`aria-label`/逐项 `<title>`；键盘排序；焦点跟随；对比度；不用 `aria-grabbed`。
- **P1-5 性能**：8000 笔 × 12 图，桌面 headless 切统计页中位数 <300ms；Android 真机无明显卡顿。
- **P1-6 Android 真机**：APK 安装；4 类图；5 风格×3 主题；长按拖动/滚动冲突/`pointercancel`；离线；备份；8k 性能。
- **P1-7 回归**：现有 52 单测、135 浏览器流程、17 Android 桥、`check-ui` 全绿；旧统计页 5 风格截图无回归（filter 选择器改动）。
- **P1-8 依赖边界**：不引 ECharts/Chart.js；SortableJS 1.15.7 + LICENSE 本地 vendor；无新 npm 依赖。

### 4.4 P2（记录，不阻塞）

- 1280/768 视觉润色；文案；次要对比度；`README.md`/`TASKS.md` 测试计数更新；截图归档。

### 4.5 数据与性能方法

- `tests/fixtures/stats-dashboard.json`：18 个月、9 支出/5 收入分类、4 账户、转账、负净额月、全零月、单条、未来日期；另附空/全零/12 图变体；视觉用 `?demo=1`。
- 性能：`node tools/perf.mjs 8000` 播种 8k 笔 → 设 12 图仪表盘 → 切换 `#/stats` 3 次取中位数；桌面 1280×900 headless，阈值 <300ms；记录 Android 真机设备/WebView 版本与主观流畅度。

### 4.6 视觉矩阵

- 390：15 页（5 风格 × 浅/深/跟随系统），每页 4 类图；截图归档 `screenshots/stats-dashboard/`（或 check-ui 输出目录）。
- 320：5 风格浅色 + 1 个深色抽查，断言 `scrollWidth <= innerWidth`；抽屉/空态/排行名称省略。
- 768/1280：5 风格无横向溢出；不做桌面专属布局。
- 结构断言：4 张卡、图例 9 项（环形）、排行全量、x 轴 ≤6、其他色 #94a3b8、filter 计算值、无 inline 主题色；旧统计页 5 风格截图。
- 空态/全零：紧凑空态、零轴、「本期收支相抵」。

### 4.7 Android 真机清单

1. `npm run build:android` 出 APK，安装到真机。
2. 导入/播种 4 类图 + 5 风格 × 3 主题，截图对照。
3. 长按 400ms 拖动：滚动优先、8px 取消、进入后锁滚动、落点保存、`pointercancel` 不丢卡。
4. 删除撤销、恢复默认确认、抽屉新增/编辑、12 张禁用。
5. 离线（飞行模式）刷新、备份导出/覆盖导入。
6. 8000 笔 × 12 图打开统计页，记录设备/WebView 版本与卡顿情况。
7. 跑 `check-android-sync`，确认 SortableJS 进入 assets。

### 4.8 发布门与执行顺序

- P0 + P1 全部通过；P2 记录在案；无未关闭 P0；现有检查全绿；Android 真机清单签过；性能阈值达标。
- 任一 P0 失败 = 不接受；P1 失败 = 阻塞发布；P2 可跟进。
- 执行顺序：① `npm test` + `check:flows` + `check:ui` + `perf` 全绿；② Android 真机清单；③ 5 风格 × 3 主题截图人工核对；④ 按 P0/P1/P2 汇总结果，过门则交接。

---

## 5. 风险与未决

| 风险 | 说明 | 处理 |
| --- | --- | --- |
| Android WebView 长按 vs 滚动 | 长按/`pointercancel`/AutoScroll 真机表现不确定 | P1-6 真机必验；SortableJS `delay/touchStartThreshold/filter`；必要时调 AutoScroll |
| ghost 不继承风格 | `fallbackOnBody` 克隆拿不到卡片圆角/阴影 | 接受半透明 ghost，或手动复制风格类；#7/P1-2 核对 |
| 12 图全量重绘 | `renderStats` 整页字符串重拼，12 图可能卡顿 | P1-5 实测；必要时局部更新/缓存 |
| filter 选择器改动 | 旧统计页环形中心文字/净额排行不再被滤 | P1-7 5 风格截图核对 |
| SortableJS 维护状态 | 1.15.7 发布于 2026-02 | 采用前看一眼近期 issue；兜底自写 Pointer（250–400 行） |
| 性能只定验收线 | 具体聚合/缓存策略留给实现 | 不阻塞规格；P1-5 达标即可 |
| 无障碍细节 | SVG 文字替代/焦点跟随/播报文案 | P1-4 验收；实现时补 |

---

## 6. 追溯表

| 来源 | 结论 | 本文位置 |
| --- | --- | --- |
| [#6 渲染与拖拽技术选型](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/6) | 手写 SVG + SortableJS 1.15.7；不引图表库 | 3.1 / 3.2 / 3.4 |
| [#2 图表配置模型与数据兼容矩阵](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/2) | 字段/矩阵/时间范围/语义/标题/12 张 | 2.2–2.6 |
| [#3 配置存储、默认仪表盘与升级迁移](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/3) | schema/sanitize/迁移/备份/恢复默认 | 2.9 |
| [#4 编辑态与新增图表抽屉原型](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/4) | B 即时式；长按 400ms；删除撤销；抽屉预览置顶；键盘手柄 | 2.7 / 3.2 |
| [#7 图表卡片视觉规格（5 风格 × 3 主题）](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/7) | 4 类图视觉规则、filter、CSS 类、响应式 | 2.8 / 3.3 |
| [#5 验收标准与测试矩阵](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/5) | P0/P1/P2、分层测试、15 页视觉矩阵、性能/真机门槛 | 4 |

**相关资产**

- 研究笔记：`research/stats-chart-tech` 分支的 [`docs/research/2026-12-01-stats-chart-tech.md`](https://github.com/wd6jbz96rp-star/milk-frog-accouts/blob/research/stats-chart-tech/docs/research/2026-12-01-stats-chart-tech.md)（未合并）。
- 交互原型：`prototype/stats-dashboard-edit` 分支的 [`docs/prototypes/2026-12-01-stats-dashboard-edit.html`](https://github.com/wd6jbz96rp-star/milk-frog-accouts/blob/prototype/stats-dashboard-edit/docs/prototypes/2026-12-01-stats-dashboard-edit.html)（未合并）。
- 地图：[#1 统计页自由仪表盘](https://github.com/wd6jbz96rp-star/milk-frog-accouts/issues/1)（6/6 子票关闭，进度 100%；保留为索引）。

---

## 7. 决策记录（含被否方案）

| 决策 | 选择 | 被否方案与原因 |
| --- | --- | --- |
| 图表渲染 | 手写 SVG + 复用 charts.js | ECharts/Chart.js：体积、主题桥接、Canvas 无障碍不划算 |
| 拖拽 | SortableJS 1.15.7 本地 vendor | HTML5 原生 DnD 在 Android WebView 不可靠；自写 Pointer 250–400 行 |
| 编辑模型 | B 即时式 | A 草稿式多一层状态/忘记点完成；C 列表式失去直接操作 |
| 排序手势 | 长按卡片 400ms | 手柄拖拽与用户偏好不符；保留手柄仅作键盘入口 |
| 删除 | 撤销 Toast | 二次确认打断操作；直接删除不可恢复 |
| 恢复默认 | 二次确认后立即保存 | 草稿式/无确认不符合 #3 的即时语义 |
| 配置矩阵 | 严格语义矩阵 | 48 种全放开会产生无意义组合；高级模式不做 |
| 时间范围 | 相对预设 + 指定月/年 | 只有相对预设丢失历史回看；任意起止日期超出范围 |
| 环形条目 | Top 8 + 其他 | 全部显示会十几片+长图例 |
| 排行条目 | 全量 | Top 10 会隐藏小项，与 #2 冲突 |
| 视觉差异 | 只切 token + 用户色 filter | 每风格专属几何工作量大、验收面大 |
| 空态 | 卡片保留 + 紧凑空态 | 自动隐藏会导致布局跳 |
| 验收工具 | 现有零依赖脚本 | Playwright 引入新框架/依赖 |
| 验收门 | P0+P1 必过，P2 记录 | 全部必过周期长；只 P0 会漏视觉/交互 |
