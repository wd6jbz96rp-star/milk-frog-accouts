# 每日记账

一个**完全离线**的本地记账应用：手动记一笔、按天/按月看明细、日历净收支、月/年统计、微信账单导入，以及 5 套可切换界面风格。

当前交付以 **Android APK** 为主；桌面端源码保留但已冻结，不再构建。

![轻卡通手账](screenshots/style-cartoon-journal.png)

## 功能

- **明细**：默认按天，支持每天/每月切换；日期用应用内月历选择；同一天按时间倒序。
- **记账**：有账目时在列表底部「＋ 记一笔」；无账目时用空状态「记一笔」；分类、账户、日期、时间、备注。
- **日历**：按天净收支发散热度图，点击某天查看明细，可「补记这天」。
- **统计**：月/年环形图、每日净额折线、年分类排行与 12 月净额排行。
- **界面风格**：轻卡通手账（默认）、自然有机、macOS 毛玻璃、枯山水、手绘涂鸦；与浅色/深色/跟随系统独立。
- **微信账单导入**：设置 → 数据 → 导入微信账单（xlsx）。先预览日期范围/笔数/收支合计/跳过行，再确认导入；按交易单号幂等去重。
- **数据**：JSON 备份导入导出、CSV 导出/导入；数据只保存在本机。
- **隐私**：不联网、不申请 INTERNET；微信 xlsx 在本地解析；签名密钥和密码不进入仓库。

## 截图

| 风格 | 预览 |
| --- | --- |
| 轻卡通手账（默认） | ![](screenshots/style-cartoon-journal.png) |
| 自然有机 | ![](screenshots/style-natural-organic.png) |
| macOS 毛玻璃 | ![](screenshots/style-macos-vibrancy.png) |
| 枯山水 | ![](screenshots/style-zen-garden.png) |
| 手绘涂鸦 | ![](screenshots/style-hand-drawn-doodle.png) |

设置页风格选择器：

![界面风格选择器](screenshots/mobile-style-picker.png)

深色版见 `screenshots/style-*-dark.png`。

## 本地预览

```bash
node serve.mjs --port 4173
```

打开 http://localhost:4173 。修改 `index.html`、`styles.css`、`js/` 会自动刷新。

想直接看带数据的界面：

```text
http://localhost:4173/?demo=1
```

## 构建 Android APK

环境：macOS / Linux、JDK 17、Android SDK（build-tools 34）。构建脚本会在 `.build/` 中准备缺失的 Gradle/SDK。

```bash
bash tools/build-android.sh
```

产物：`dist/每日记账-<version>.apk`。

发布签名需要本地的 `android/key.properties` 和 `android/keystore/release.jks`：

```properties
storeFile=keystore/release.jks
storePassword=...
keyAlias=...
keyPassword=...
```

`android/key.properties`、`android/keystore/`、`*.jks` 已被 `.gitignore` 排除，**不会提交**。没有本地签名时会生成未签名 release APK，仅用于开发检查。

`dist/`、`.build/`、`android/app/build/`、`android/app/src/main/assets/www/` 都是生成物，不提交。

## 测试

```bash
npm test                  # 纯逻辑单元测试（52 项）
npm run check:flows       # 浏览器端完整交互（135 项，需要 Chrome）
npm run check:android     # 假 Android 桥自检（17 项）
npm run check:ui          # 响应式/离线/风格截图检查
```

## 项目结构

```text
.
├── index.html / styles.css / sw.js
├── js/                     # 纯前端逻辑：core/store/views/app/import 等
│   └── vendor/             # 离线 SheetJS（Apache-2.0）
├── tests/                  # Node 单测 + 假 xlsx 样例
├── tools/                  # 构建与浏览器自检脚本
├── android/                # Android WebView 壳、通知监听与签名配置
├── desktop/                # 冻结的 Electron 源
├── tauri/                  # 冻结的 Tauri 源
├── screenshots/            # README/验收截图
├── icons/                  # PWA/Android 图标
├── README.md
└── TASKS.md                # 已验收任务清单
```

## 说明

- 数据默认保存在浏览器 `localStorage`；Android 版保存在应用私有目录。
- 卸载 Android 应用会删除本地账目，卸载前先导出 JSON 备份。
- 微信导入只支持微信支付导出的 `.xlsx`，不做支付宝；转账、退款和已退款原单会跳过，红包按收入导入。
- 通知自动记账的设置页 UI 已移除；当前主流程为手动记账和微信账单导入。
- SheetJS 版权与许可见 `js/vendor/xlsx.LICENSE`。

## 任务记录

实现过程中的需求、取舍和验收记录见 [TASKS.md](TASKS.md)。
