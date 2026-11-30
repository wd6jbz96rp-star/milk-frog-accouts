# 统计页自由仪表盘：渲染与拖拽技术选型

> **为什么放在 `docs/research/`**：仓库原有笔记只有 `docs/agents/`（agent 约定）与 `docs/adr/`（由 `docs/agents/domain.md` 约定，目前为空），没有既存的"调研"惯例。本文件是 wayfinder 地图 #1「统计页自由仪表盘」下子票 #6 的一次性调研产物，不是需长期维护的约定文档，因此新开 `docs/research/`，按 `YYYY-MM-DD-主题.md` 命名，与 `docs/adr` 平级、互不干扰。若后续同类调研增多，可再把该目录写进 `docs/agents/domain.md`。

- 地图：#1「统计页自由仪表盘」
- 子票：#6「渲染与拖拽技术选型」
- 结论一句话：**图表继续手写 SVG（复用 `js/charts.js`，竖向柱状图的渲染器其实已经写好了，只是没人调用）；拖拽用 SortableJS 1.15.7 本地 vendor（MIT，45 KB / gzip 15 KB），并在其之上补键盘排序与无障碍；不引入 ECharts / Chart.js。**

---

## 0. 一句话结论

| 问题 | 结论 |
| --- | --- |
| 图表怎么画 | 手写 SVG，扩展 `js/charts.js`。四种图里三种渲染器已存在（环形 `donutChart`、折线 `netLineChart`、竖向双柱 `trendChart`），只有"横向排行"是 HTML/CSS（`rankBars`，建议保持 HTML）。新增工作量集中在**数据聚合 + 参数化**，不在绘图。 |
| 拖拽用什么 | **SortableJS 1.15.7**，vendor 到 `js/vendor/sortable.min.js`（MIT）。理由：触摸走 Pointer 事件、自带边缘自动滚动、有拖拽把手与过滤、零依赖、体积可接受。**不要用 HTML5 原生 DnD**。必须自己补：`touch-action`、键盘排序、卡片 aria 描述。 |
| 为什么不上图表库 | ECharts 全量 `echarts.min.js` 1.12 MB（gzip 369 KB）、Chart.js 208 KB（gzip 72 KB）；两者都要用 JS 配置对象重新映射 5 套风格 × 3 主题的 token，Chart.js 更是纯 Canvas（官方明说 Canvas 不能用 CSS 定制、内容对读屏不可见）。收益不抵成本。 |

---

## 1. 仓库现状（一手证据）

只读代码，不改代码。所有行号对应当前 `main`（`4ce532d`）。

### 1.1 图表：`js/charts.js`（254 行，零依赖）

| 函数 | 行 | 产出 | 现状 |
| --- | --- | --- | --- |
| `trendChart(months)` | `js/charts.js:39` | **竖向分组柱状图**（近 N 月收支双柱，含网格/刻度/空态） | **已实现，但全仓库没有任何调用点**（`grep -rn trendChart` 只命中定义 `:39` 与导出 `:250`） |
| `donutChart(items,total,opts)` | `js/charts.js:116` | 环形占比（`stroke-dasharray` + `pathLength=100`） | 已用于 `js/views.js:528` |
| `netLineChart(series)` | `js/charts.js:159` | 每日净额折线（零轴双色分段 + 数据点 `<title>`） | 已用于 `js/views.js:672` |
| `rankBars(items)` | `js/views.js:550` | 横向排行条 | **不是 SVG**，是 `div.rank-track` + `span.rank-fill` 的宽度百分比 |

关键含义：

1. **"补竖向柱状图"的真实成本接近零**：`trendChart` 已经有 `niceMax()`（`js/charts.js:13`）、`axisLabel()`（`:26`）、网格、空态、每根柱子的 `<title>` 悬浮提示。差的是把它从"只认 `{month,incomeCents,expenseCents}` 双系列"参数化成"任意 `{key,label,value,color}` 的单/多系列"。
2. **`netLineChart` 是净额专用**（正负分色、零轴在中线，`:171`）。要画"支出趋势 / 收入趋势"需要一层泛化，不能直接复用。
3. **分类颜色是用户数据，不是主题 token**：`donutChart` 把 `it.color` 直接写进 `stroke`（`js/charts.js:136`），`rankBars` 写进 `style="background:…"`（`js/views.js:565`）。主题适配只能靠 CSS `filter`（见 1.3）。

### 1.2 统计页结构：`js/views.js`

- `renderStats(ctx)`（`js/views.js:614`）：年/月两种模式，纯字符串拼接，卡片是**全宽单列**的 `<section class="card">`（`:646`、`:665`）。
- 卡片 = `donutCard`（`:524`）+ 折线/排行区块。
- 事件走 `data-act` 委托：`app.js:1874` `stats-mode`、`app.js:1876` `stats-type`。新增交互（拖拽/选图/换维度）沿用这个模式即可，不需要新框架。
- 现有统计偏好已持久化：`state.statsMode` 从 `settings` 读（`js/app.js:111`），写入走 `store.setStatsMode`（`js/app.js:496`）。**布局顺序可以沿用同一套 settings 通道**：settings 整体在 `js/store.js:462` 被序列化进备份 payload（`version: 2`），意味着新增字段必须同时改 `sanitizeSettings`（`js/store.js:407`、`:433`、`:446`），否则旧备份恢复会丢字段。

### 1.3 5 套风格 × 3 主题的 token 组织：`styles.css`（5092 行）

- 基础 token：`:root`（`styles.css:2`）；深色 `html[data-theme='dark']`（`:33`）；跟随系统 `@media (prefers-color-scheme: dark) html[data-theme='auto']`（`:64`）。
- 默认风格（轻卡通手账）另有一整套组件级 token：第二个 `:root`（`styles.css:2807`），含 `--font-body/--font-display/--font-num`、圆角、渐变 `--bar-fill` 等；其深色/auto 变体在 `:2918` / `:2946`。
- 5 套风格各有一段 `html[data-style='…']` 覆盖：`natural-organic`（`:3956`）、`macos-vibrancy`（`:4201`）、`zen-garden`（`:4432`）、`hand-drawn-doodle`（`:4685`）；默认档 `cartoon-journal` 无 `data-style` 覆盖块。合计 138 条 `html[data-style…]` 规则。
- 通用组件 token 统一下发：`html[data-style] body { font-family: var(--font-body) }`（`:3410`），`html[data-style] .donut-value { font-family: var(--font-num) }`（`:3476`）。
- **图表已经是纯 token 驱动**：
  - `.chart-grid { stroke: var(--border) }`、`.chart-axis { fill: var(--muted) }`、`.chart-empty { fill: var(--muted) }`（`styles.css:1319`–`:1337`）
  - `.bar-expense { fill: var(--expense) }`、`.bar-income { fill: var(--income) }`（`:1339`–`:1347`）
  - `.donut-track { stroke: var(--surface-2) }`、`.donut-value { fill: var(--text) }`（`:1386`、`:1399`）
  - `.net-line.line-income { stroke: var(--income) }` 等（`:2593`–`:2612`）
- **分类色（数据 hex）靠 `filter` 统一压饱和度**，已按风格写了覆盖：

  ```css
  html[data-style='natural-organic'] .donut,
  html[data-style='natural-organic'] .rank-fill,
  html[data-style='natural-organic'] .cat-dot,
  html[data-style='natural-organic'] .donut-legend-item i { filter: saturate(0.82) sepia(0.06); }
  ```

  见 `styles.css:5009`–`:5035`（`macos-vibrancy` 0.85、`zen-garden` 0.55、`hand-drawn-doodle` 1.05）。**新增的竖向柱状 SVG 必须把自己的根类名加进这四条选择器**，否则会变成唯一一个"没被风格化"的图。

结论：**"CSS 变量统一驱动 SVG" 在这个仓库不是设想，是既成事实**——只要新图沿用 `.chart-grid/.chart-axis/.bar-*` 这类钩子，5 风格 × 3 主题自动生效，零 JS 参与。拖拽态同理，见 §3.4。

### 1.4 离线 / 打包约束

- `package.json` **没有 `dependencies` 字段**，`npm test` 只跑 `node --test`；全部页面脚本是 `index.html:109`–`:117` 的普通 `<script>` 顺序加载，**没有打包器**。
- 现有唯一的第三方库是本地 vendor：`index.html:115` 加载 `./js/vendor/xlsx.full.min.js`，同目录 `js/vendor/xlsx.LICENSE`（Apache-2.0 全文），`README.md:106` 用一行说明"SheetJS 版权与许可见 `js/vendor/xlsx.LICENSE`"。
- Service Worker 显式列出资源：`sw.js:6` 起 `ASSETS`，`./js/vendor/xlsx.full.min.js` 在 `sw.js:16`。**新增 vendor 文件必须同时改 `sw.js` 的 `ASSETS` 并递增 `CACHE` 版本**（`sw.js:3`，当前 `dka-shell-v10`）。
- Android 资源同步是整目录复制：`tools/sync-assets.mjs:11` `const ITEMS = ['index.html','styles.css','manifest.webmanifest','icons','js']`——把文件放进 `js/vendor/` 就会被自动带进 `android/app/src/main/assets/www/`，无需改脚本。
- Android 壳：`minSdk 29 / targetSdk 34`（`android/app/build.gradle:19`–`21`）；`MainActivity` 打开 JS + DOM Storage（`MainActivity.java:63`–`64`），`MIXED_CONTENT_NEVER_ALLOW`（`:71`），`setCacheMode(LOAD_NO_CACHE)`（`:73`），无自定义 `onTouch`。
- 运行时零网络：`grep -rn "fetch(\|XMLHttpRequest" js/*.js` 无命中。任何选型都必须保持这一点（纯本地文件、不发请求）。

---

## 2. 图表渲染选型

### 2.1 各图的最小改动（手写 SVG 路线）

| 图 | 现有资产 | 需要新增 | 估算改动 |
| --- | --- | --- | --- |
| 环形占比 | `donutChart` | 无（只把 `opts` 扩成 `{label, metric}`） | 0–10 行 |
| 折线趋势 | `netLineChart` | 抽出 `lineChart({points, valueKey, zeroLine})`，`netLineChart` 保留为薄包装以免动到 `views.js:672` | 40–60 行 |
| 竖向柱状对比 | `trendChart`（**未被调用**） | `barChart({items:[{key,label,value,color?,label2?,value2?}]})`：单系列/双系列开关、横轴标签抽稀、`aria-label` 参数化 | 60–90 行（在现有 70 行骨架上改） |
| 横向排行 | `rankBars`（HTML） | 无（保持 HTML，不要为"统一技术"改成 SVG） | 0 |

为什么横向排行保持 HTML：文本标签走正常 CSS 排版（5 套风格的字体/字号直接生效），长分类名自动换行，读屏天然可读；改成 SVG 只会让文本布局和主题适配变难，没有收益。

### 2.2 CSS 变量能否统一驱动 SVG 与拖拽态

能，且已被验证（§1.3）。需要守住三条：

1. 新 SVG 元素**只挂 class，不写 inline `fill`/`stroke`**（分类色除外，它本来就是数据）。
2. 新图的根类名加入 `styles.css:5009`–`:5035` 的 `filter` 覆盖列表。
3. 字号用 token 而不是写死：现有 `.chart-axis { font-size: 11px }` 是硬编码，`donut-value` 的 `font-weight: 700` 也是硬编码；新图若要贴合 `--font-display / --display-weight`，应改用 var（可选优化，不阻塞）。

SVG 的 `<title>` 提供可访问名称，这一点 MDN 明确：`<title>` "provides an accessible, short-text description of any SVG container element or graphics element"，浏览器通常还会把它显示成 tooltip（[MDN `<title>` — the SVG accessible name element](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/title)）。现有代码已经在每根柱/每个扇区上用了 `<title>`（`js/charts.js:94`、`:138`、`:228`），**柱状图沿用即可拿到逐条数据的读屏描述**。

### 2.3 为什么不上 ECharts / Chart.js

实测体积（2026-12-01 从 unpkg 拉取官方 dist，`wc -c` + `gzip -c`）：

| 库 | 版本 | 文件 | 原始 | gzip |
| --- | --- | --- | --- | --- |
| SortableJS | 1.15.7 | `Sortable.min.js` | 45,478 B | 15,088 B |
| Chart.js | 4.6.2 | `chart.umd.min.js` | 212,619 B | 72,103 B |
| ECharts | 6.1.0 | `echarts.min.js` | 1,121,883 B | 369,270 B |

（APK 里是未压缩的 assets，按原始体积算，还要计入 APK 压缩前的 asset 体积。）

- **ECharts**：Apache-2.0（[LICENSE](https://github.com/apache/echarts/blob/master/LICENSE)），Canvas 默认、v4 起可选 SVG（[Canvas vs. SVG](https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/)）。官方对移动端的建议正是"低端 Android 用 SVG renderer 更省内存"，但**它没有 CSS 变量概念**：主题要么用内置主题对象，要么手写 JS 配置把 15 种（5×3）token 组合映射进去，要么在切换 `data-style/data-theme` 时逐图 `dispose()`+重建。而本仓库的主题切换是纯 CSS 属性翻转（`app.js` 只改 `html[data-style]`/`data-theme`），接 ECharts 等于把"CSS 一处改、全局生效"退化成"每图重建"。体积上，drop-in 全量 1.12 MB；想瘦身必须上 `echarts/core` 按需引入（[Import ECharts](https://echarts.apache.org/handbook/en/basics/import/)），而**本仓库没有打包器**，要为此引入 rollup/esbuild，给一个离线单页应用增加构建链，不划算。
- **Chart.js**：MIT（[LICENSE](https://github.com/chartjs/Chart.js/blob/master/LICENSE.md)），208 KB。官方文档原文："Chart.js renders chart elements on an HTML5 canvas unlike several others… **canvas rendering disallows CSS styling**, so you will have to use built-in options for that, or create a custom plugin or chart type"（[Chart.js docs](https://www.chartjs.org/docs/latest/)）。这与本仓库 15 种主题组合的 CSS token 体系直接冲突。
- **Canvas 的无障碍硬伤**（Chart.js 就踩这条）：MDN 原文"`<canvas>` on its own is just a bitmap and does not provide information about any drawn objects. Canvas content is not exposed to accessibility tools as semantic HTML is. In general, you should avoid using canvas in an accessible website or app."（[MDN canvas — Accessibility](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/canvas#accessibility)）。Chart.js 自己的无障碍文档也承认 "the canvas content will not be accessible to screen readers"，只能由使用者给 canvas 补 `role/aria-label`（[Chart.js Accessibility](https://www.chartjs.org/docs/latest/general/accessibility.html)）。而 ECharts 的 `aria.show` 是**默认关闭**的，且 v5 起 `AriaComponent` 不再默认引入，要手动 import（[ECharts Aria](https://echarts.apache.org/handbook/en/best-practices/aria/)）——在我们没有构建链的前提下，这条"默认关闭 + 手动 import"很别扭。
- **离线**：三者都可以本地 vendor（无运行时请求），所以"能不能离线"不是区分点；区分点是**体积 + 主题映射方式 + 无障碍默认值**。

> 一句话：图表库省的是"画图"的代码，但本项目画图代码已经写完了；图表库加的是"主题桥接 + 构建链 + 体积"，而这三样正好是这个仓库最不需要的。

---

## 3. 拖拽选型

### 3.1 先排除 HTML5 原生 DnD（`draggable=true` + drag 事件）

三条一手证据：

1. **MDN 对移动端的判断**：桌面浏览器支持相对完整，但 "这个数据也显示出**拖放操作在移动浏览器中支持得非常弱**"（[MDN HTML 拖放 API（zh-CN）](https://developer.mozilla.org/zh-CN/docs/Web/API/HTML_Drag_and_Drop_API)，"互操作性"节）。规范本身也不承诺触摸能发起拖拽（[WHATWG HTML · Drag and drop](https://html.spec.whatwg.org/multipage/dnd.html)）。
2. **caniuse 数据**：`dragndrop` 在 Chromium-on-Android 上的备注是 "Not supported in Chromium browsers on Android 6 or older"（[features-json/dragndrop.json](https://github.com/Fyrd/caniuse/blob/main/features-json/dragndrop.json) note #4）——只覆盖 API 存在性，不覆盖"手指能不能拖起来"。
3. **SortableJS 自己的源码把 Android 排除在原生 DnD 之外**（最有力的证据，因为它是天天和这个 API 打交道的库）：

   ```js
   // src/Sortable.js:150
   supportDraggable = documentExists && !ChromeForAndroid && !IOS && ('draggable' in document.createElement('div')),
   // src/Sortable.js:419
   this.nativeDraggable = options.forceFallback ? false : supportDraggable;
   ```

   也就是说 Android WebView 的 UA 里同时有 "Chrome" 与 "Android"，会被 `ChromeForAndroid` 正则命中 → `nativeDraggable = false` → 走它自己的 Pointer/Touch 事件路径（`src/Sortable.js:705` `if (!this.nativeDraggable || touch)`）。

结论：**Android WebView 里触摸拖拽不能依赖 HTML5 DnD**。要么用库的 Pointer 路径，要么自写 Pointer 事件。

### 3.2 SortableJS 事实核查

| 维度 | 事实 | 来源 |
| --- | --- | --- |
| 许可证 | MIT（`Copyright (c) 2019 All contributors to Sortable`） | [LICENSE](https://github.com/SortableJS/Sortable/blob/master/LICENSE)、`package.json` `"license": "MIT"` |
| 版本 | 1.15.7，发布于 2026-02-11 | [npm registry `sortablejs`](https://registry.npmjs.org/sortablejs) |
| 依赖 | 零运行时依赖（`files: Sortable.js, Sortable.min.js, modular/, src/`） | [package.json](https://github.com/SortableJS/Sortable/blob/master/package.json) |
| 体积 | `Sortable.min.js` 45,478 B / gzip 15,088 B（含 AutoScroll、OnSpill、Swap、MultiDrag 插件） | 本地实测 |
| 触摸 | Pointer 优先：`supportPointer: Sortable.supportPointer !== false && ('PointerEvent' in window) && (!Safari || IOS)`（`src/Sortable.js:398`），Android WebView 走 `pointerdown/pointermove/pointerup` | [src/Sortable.js](https://github.com/SortableJS/Sortable/blob/master/src/Sortable.js) |
| 触摸滚动冲突 | 拖拽进行中**全局拦截 touchmove**：`on(document,'touchmove',evt=>{ if((Sortable.active||awaitingDragStarted)&&evt.cancelable) evt.preventDefault() })`（`src/Sortable.js:1958` 附近）；滚动位置改由 AutoScroll 边缘滚动接管，默认 `scrollSensitivity:30, scrollSpeed:10, bubbleScroll:true` | 同上 + [entry/entry-defaults.js](https://github.com/SortableJS/Sortable/blob/master/entry/entry-defaults.js)（默认挂载 `AutoScroll`） |
| 拖拽把手/防误触 | `handle`、`filter`、`delay`、`delayOnTouchOnly`、`touchStartThreshold`、`fallbackTolerance` | [README 选项](https://github.com/SortableJS/Sortable/blob/master/README.md) |
| 一致性 | `forceFallback:true` 可让桌面与移动统一走 ghost 克隆；`fallbackOnBody:true` 把克隆挂到 `body`，避免在滚动容器内被 `transform` 影响 | README `forceFallback` 节 |
| 无障碍 | **没有任何内置支持**：`src/Sortable.js` 全文搜不到 `aria` / `tabindex` / 键盘重排（仅 MultiDrag 的 `multiDragKey` 监听 keydown） | 本地对 1.15.7 源码与 min 版 grep |
| 维护状态 | 仍在发版（1.15.7，2026-02）；issue/PR 活跃度需在采用前自行观察一次 | npm registry |

### 3.3 自写 Pointer 事件方案的复杂度

MDN 把 Pointer 事件定位成"一个 DOM 事件模型同时处理鼠标/笔/触摸"（[MDN Pointer events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events)，Baseline: 2020-07 起 widely available），所以技术上完全可行。但要达到 SortableJS 同等手感，需要自己实现：

1. `pointerdown` 起手 → `setPointerCapture` 捕获指针（否则手指滑出把手就丢事件）——[MDN `setPointerCapture`](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture)。
2. `touch-action` 决策：**这是最容易翻车的一步**。MDN 原文："An application using Pointer events will receive a `pointercancel` event when the browser starts handling a touch gesture"（[MDN `touch-action`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action)）。不设 `touch-action:none` 的话，手指一竖划，浏览器接管滚动 → `pointercancel` → 拖拽中断。
3. 拖拽阈值 + 长按区分"想滚动"与"想拖"（Sortable 用 `delay`/`touchStartThreshold`/`fallbackTolerance` 三件套）。
4. 位置跟随：ghost 元素 `transform` + 相对滚动容器补偿。
5. 命中判定与插入：`elementFromPoint`、同轴方向判断、插入线显示、`insertBefore` 后重排。
6. 边缘自动滚动（列表 12 张卡片必然超过一屏）。
7. 中途取消（`pointercancel`、`Escape`）、拖拽结束落库。
8. 与页面既有滚动的共存策略。

粗略量级：**250–400 行**新代码 + 一套只能在真机上手测的边界条件。相比之下 SortableJS 是 45 KB 的成熟实现。除非"零第三方依赖"是硬性产品红线（目前不是——`xlsx` 已经开了先例），否则自写不划算。

### 3.4 推荐方案与必须补的配置

**选 SortableJS 1.15.7 本地 vendor**，并按下述配置与补丁使用：

```js
// 选型示意，不是实现代码
Sortable.create(listEl, {
  handle: '.chart-card-grip',   // 只允许从把手拖，正文区保留滚动
  forceFallback: true,          // 桌面/移动同一套 ghost，行为一致
  fallbackOnBody: true,         // ghost 挂 body，避免滚动容器 transform 干扰
  fallbackTolerance: 4,         // 4px 内视为点击，不算拖
  animation: 150,
  ghostClass: 'is-ghost',
  chosenClass: 'is-chosen',
  dragClass: 'is-drag',
  onEnd: saveOrder,             // 落库到 settings
});
```

CSS 侧必须补两条（否则 Android 上会被滚动抢走手势）：

```css
.chart-card { touch-action: pan-y; }        /* 卡片本体：允许竖向滚动 */
.chart-card-grip { touch-action: none; }    /* 把手：把手势完全交给 JS */
.is-ghost { opacity: .35; }
.is-chosen { box-shadow: var(--shadow); }
```

拖拽态用 class + token，**5 风格 × 3 主题自动继承**（与 §1.3 同一机制）。需要额外注意：`fallbackClass` 默认 `sortable-fallback` 的克隆是 `position:fixed` + `z-index:100000`（源码 `_appendGhost`），用 `fallbackOnBody:true` 后它在 body 上，不会继承卡片的风格类——**如果希望 ghost 也带风格（圆角/边框），需要手动把卡片的 `data-style` 作用域内的类复制到克隆上，或干脆接受"ghost 半透明"的简化**（现有风格差异主要体现在圆角/阴影/字体，半透明 ghost 已足够）。

### 3.5 无障碍：SortableJS 没有，必须自己补

- WAI-ARIA 1.2 里 `aria-grabbed` 与 `aria-dropeffect` 都已标注 **deprecated**（"aria-grabbed [Deprecated in ARIA 1.1]"、"aria-dropeffect [Deprecated in ARIA 1.1]"，[WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/#aria-grabbed)）。所以**不要**用 `aria-grabbed` 表达"正在拖"。
- 可行且成本低的做法：
  1. 把手做成真正的 `<button type="button" class="chart-card-grip" aria-label="拖动排序：<图表名>">`，让读屏能聚焦。
  2. 键盘路径独立于拖拽：把手聚焦时 `ArrowUp/ArrowDown` 交换相邻卡片；或提供"上移/下移"菜单项。交换后把结果写进 `aria-live="polite"` 的隐藏状态区（"已移到第 2 张，共 8 张"）。
  3. 卡片容器 `role="list"`、卡片 `role="listitem"`（或 `aria-posinset/aria-setsize`），让读屏报"第 3 张，共 8 张"。
  4. 图表本身沿用 SVG `role="img"` + `aria-label` + 每根柱子的 `<title>`（`js/charts.js:59`、`:94`）。

---

## 4. 本地 vendor 与许可证记录（照抄 xlsx 先例）

现状：`js/vendor/xlsx.full.min.js` + `js/vendor/xlsx.LICENSE`（Apache-2.0 全文）+ `README.md:106` 一行说明 + `sw.js:16` 进缓存清单。新增 SortableJS 时照做：

| 动作 | 具体 |
| --- | --- |
| 放文件 | `js/vendor/sortable.min.js`（45,478 B，不改内容，保留上游 banner / 在文件头补一行 `/* sortablejs 1.15.7 | MIT | https://github.com/SortableJS/Sortable */`） |
| 放许可证 | `js/vendor/sortable.LICENSE`（MIT 全文 + 版权行 `Copyright (c) 2019 All contributors to Sortable`） |
| 页面引入 | `index.html` 在 `js/charts.js` 之前或之后、`js/app.js` 之前加 `<script src="./js/vendor/sortable.min.js"></script>` |
| Service Worker | `sw.js` 的 `ASSETS` 增加 `'./js/vendor/sortable.min.js'`，并把 `CACHE` 从 `dka-shell-v10` 递增 |
| README | 在"说明"节补一行，与 `README.md:106` 同格式 |
| 版本记录 | 选型笔记与提交信息里写明版本号（`1.15.7`）与取件地址（unpkg/npm），便于日后升级比对 |
| Android | 无需改脚本：`tools/sync-assets.mjs:11` 整目录复制 `js/`，`android/app/src/main/assets/www/` 是生成物（`.gitignore` 已排除） |

注意：**不要引入任何 `import`/ESM/CJS 形态**——这个仓库没有打包器，`<script>` 直接跑 UMD 才是零成本路径。SortableJS 1.15.7 的 npm 入口就是 UMD 的 `Sortable.min.js`（`package.json` `"main": "./Sortable.min.js"`），可以直接取。ECharts 6 的 drop-in 也是 UMD `dist/echarts.min.js`，但我们不选它（§2.3）。

---

## 5. 结论

### 5.1 图表怎么画

- **继续手写 SVG，零新增运行时依赖。**
- 在 `js/charts.js` 里：
  - 把 `trendChart`（`js/charts.js:39`，目前是死代码）改造成通用 `barChart({items, series, showZeroLine})`，竖向柱状对比直接落地；
  - 把 `netLineChart` 的绘制内核抽成 `lineChart`，`netLineChart` 保留薄包装；折线趋势（支出/收入/净额）复用；
  - `donutChart` 只扩参；
  - 横向排行**保持** `rankBars` 的 HTML 实现。
- 所有新图坚持：只挂 class 不写 inline 颜色、字号/网格/坐标轴走既有 token 类、根类名加入 `styles.css:5009`–`:5035` 的风格 `filter` 列表。
- 每图加 `role="img"` + `aria-label` + 逐条 `<title>`；空态沿用 `.chart-empty`。
- **不引入 ECharts / Chart.js**：体积、主题桥接成本、Canvas 无障碍三者都不合算（§2.3）。

### 5.2 拖拽用什么

- **SortableJS 1.15.7，MIT，本地 vendor 到 `js/vendor/`**（45 KB / gzip 15 KB，零依赖）。
- 配置：`handle` 把手 + `forceFallback:true` + `fallbackOnBody:true` + `fallbackTolerance`；CSS 侧 `touch-action: pan-y`（卡片）/ `none`（把手）。
- 排序结果持久化进 `settings`（与 `statsMode` 同一通道），并同步改 `sanitizeSettings`（最多 12 张、白名单图表 id）。
- **必须自己补无障碍**：可聚焦的把手按钮、键盘上下移、`aria-live` 播报；不要用已废弃的 `aria-grabbed`。
- 不用 HTML5 原生 DnD（§3.1）：Android WebView 触摸下不可靠，连 SortableJS 自己都把 Android 的 `nativeDraggable` 关掉了（`src/Sortable.js:150`）。

---

## 6. 未决风险 / 需要真机验证的点

1. **`touch-action` + Sortable 的真实表现**：库本身不设 `touch-action`（源码无该属性），只靠拖拽中的全局 `touchmove.preventDefault()`。若把手漏设 `touch-action:none`，会出现"拖到一半被滚动打断（pointercancel）"。必须在 Android WebView 真机上验证一遍（低端机 + 高刷新屏各一台更稳）。
2. **长列表自动滚动体验**：AutoScroll 默认 `scrollSensitivity:30 / scrollSpeed:10`，12 张卡片的页面里可能需要调参（尤其手账风格圆角大、卡片高）。
3. **ghost 克隆不继承风格**：`fallbackOnBody:true` 的克隆挂在 `body` 上，拿不到 `html[data-style] .card` 的圆角/阴影/边框。需要产品确认"半透明 ghost"是否可接受。
4. **风格 `filter` 覆盖漏项**：新增 SVG 若忘记加进 `styles.css:5009`–`:5035`，会在大屏上一眼看出风格不一致；建议在 `tests/ui-style.test.js` 或 `tools/check-ui.mjs` 里加一条"5 种 style 下图表根节点存在且拿到 filter"的断言。
5. **12 张卡片×每图一次 SVG 重排的性能**：目前 `renderStats` 是整页字符串重拼（`js/views.js:614`），12 张全部重绘可能带来可感知卡顿；是否要引入局部更新（只重绘单张卡）需要实测，属于实现票的范围。
6. **无障碍键盘排序的交互细节**（是否要"拖拽模式"切换、焦点如何跟随卡片）需要设计确认。
7. **SortableJS 维护状态**：1.15.7 发布于 2026-02，采用前建议看一眼近 6 个月的 issue 关闭率；若担心，可退化为"自写 Pointer 事件 + 只做把手拖拽"（§3.3，250–400 行），但这是兜底不是首选。

---

## 7. 参考来源（全部一手）

**图表 / 无障碍**
- MDN `<title>` — the SVG accessible name element — https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/title
- MDN `<canvas>` — Accessibility — https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/canvas#accessibility
- MDN Pointer events — https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events
- MDN `Element.setPointerCapture()` — https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture
- MDN `touch-action` — https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action
- MDN HTML 拖放 API（zh-CN，互操作一节）— https://developer.mozilla.org/zh-CN/docs/Web/API/HTML_Drag_and_Drop_API
- WHATWG HTML · Drag and drop — https://html.spec.whatwg.org/multipage/dnd.html
- caniuse `dragndrop` 数据 — https://github.com/Fyrd/caniuse/blob/main/features-json/dragndrop.json
- caniuse `pointer` 数据 — https://github.com/Fyrd/caniuse/blob/main/features-json/pointer.json
- WAI-ARIA 1.2（`aria-grabbed`/`aria-dropeffect` deprecated）— https://www.w3.org/TR/wai-aria-1.2/#aria-grabbed

**SortableJS**
- README（选项、forceFallback、支持 touch）— https://github.com/SortableJS/Sortable/blob/master/README.md
- LICENSE（MIT）— https://github.com/SortableJS/Sortable/blob/master/LICENSE
- src/Sortable.js（`supportDraggable` 排除 Chrome/Android、`nativeDraggable`、全局 touchmove 拦截、AutoScroll 默认值）— https://github.com/SortableJS/Sortable/blob/master/src/Sortable.js
- entry/entry-defaults.js（默认挂载 AutoScroll）— https://github.com/SortableJS/Sortable/blob/master/entry/entry-defaults.js
- package.json（main=Sortable.min.js，零依赖，MIT）— https://github.com/SortableJS/Sortable/blob/master/package.json
- npm 元数据（1.15.7 / 2026-02-11）— https://registry.npmjs.org/sortablejs

**ECharts / Chart.js**
- ECharts Canvas vs. SVG — https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/
- ECharts Aria（默认关闭、v5 起需手动 import AriaComponent）— https://echarts.apache.org/handbook/en/best-practices/aria/
- ECharts Import（tree-shaking / 按需引入）— https://echarts.apache.org/handbook/en/basics/import/
- ECharts LICENSE（Apache-2.0）— https://github.com/apache/echarts/blob/master/LICENSE
- Chart.js docs（Canvas 渲染、不能用 CSS 定制）— https://www.chartjs.org/docs/latest/
- Chart.js Accessibility — https://www.chartjs.org/docs/latest/general/accessibility.html
- Chart.js LICENSE（MIT）— https://github.com/chartjs/Chart.js/blob/master/LICENSE.md

**Android WebView**
- Chromium Android WebView README（"Android WebView is an Android system component for displaying web content"）— https://chromium.googlesource.com/chromium/src/+/main/android_webview/README.md
- Chromium WebView prerelease（Stable "Installed and updated by default on every Android device with WebView"；"update Android System WebView in the Play Store"；Android 10+ 独立更新通道）— https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/prerelease.md
- Android WebView 指南（"WebView runs on a Chromium-based engine"）— https://developer.android.com/guide/webapps/webview

**体积实测**（2026-12-01，`curl https://unpkg.com/...` + `wc -c` + `gzip -c`）
- `sortablejs@1.15.7/Sortable.min.js` → 45,478 B / 15,088 B gzip
- `chart.js@4.6.2/dist/chart.umd.min.js` → 212,619 B / 72,103 B gzip
- `echarts@6.1.0/dist/echarts.min.js` → 1,121,883 B / 369,270 B gzip
