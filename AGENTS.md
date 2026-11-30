# AGENTS.md

本文件为 `ustb-manager` 仓库的唯一项目规则与工程约定（不额外维护 `CLAUDE.md` 等副本）。项目动态进展、当前待定决策与下一步安排统一维护在根目录的 [`STATUS.md`](./STATUS.md)。

## 1. 会话启动与进度同步

- 新会话进入本项目时，先阅读 [`STATUS.md`](./STATUS.md) 掌握当前进展与未决事项，再开始动手。
- 每当完成阶段性任务、拍板重要方案、调整范围或产生新交付物时，由 Agent 主动同步更新 [`STATUS.md`](./STATUS.md)。
- 技术选型、环境安装、代码实现、验证与打包全权由 Agent 自主完成；向用户汇报时使用清晰的产品与体验语言，平实准确、自然克制，少抛底层实现细节，避免不直白的内部简称。

## 2. 仓库结构与职责分工

- `backend/`：FastAPI + Pydantic + httpx 后端服务，统一封装北京科技大学统一身份认证与本研一体教务系统（BYYT）适配层、加密 SQLite 会话存储及校园网接口；导出 `backend/openapi.json` 作为接口契约来源。
- `frontend/`：React + TypeScript + Ant Design + Vite 网页端，通过 `backend/openapi.json` 自动生成接口类型。
- `miniapp/`：原生微信小程序（TypeScript），使用 Bearer Token 鉴权，与网页端共享同一份生成的接口类型。
- `android/`：全新重构中的原生安卓客户端（Kotlin + Jetpack Compose，直连学校教务与校园网，旧版已由用户删除待重建）。
- `docs/`：部署与回滚手册（`DEPLOYMENT.md`）、历史升级蓝图（`UPGRADE_BLUEPRINT.md`）与后端/Web/小程序升级状态记录（`IMPLEMENTATION_STATUS.md`）。

## 3. 核心业务与安全红线

- **严禁真实写操作测试**：任何自动化测试均不得向学校真实教务系统发起选课、退课、提交购物车等业务写操作。
- **选课写操作安全语义**：所有选课写操作前必须执行冲突预检，严格遵守返回码语义（`1` 无冲突、`-9` 冲突提示、`-1` 禁止操作），且写操作不自动重试。
- **隐私与凭证脱敏**：严禁将真实账号、密码、短信验证码、Cookie、Session Token、手机号、学号、姓名、成绩或真实响应报文原样提交到仓库或写入日志；测试夹具必须完成脱敏。
- **业务口径一致性**：
  - 绩点（GPA）默认只向用户展示教务系统官方口径。
  - 学期上下文必须区分“行政学期”与“按日期教学学期”（特别是夏季学期与周次计算）。
  - 选课方式、课程类别等配置以系统动态返回为准，不在客户端写死。
- **接口契约同步**：改动 `backend/` 对外接口或数据模型后，必须同步更新 `backend/openapi.json`，并重新生成 `frontend/` 与 `miniapp/` 的接口类型定义。
- **校园网保护边界**：除非明确立项改造校园网后端逻辑，否则不得破坏现有校园网路由与冒烟测试。
- **正式交付禁绝内部版本号**：所有前端页面、客户端界面与正式交付文档中不得出现内部版本号标识。

## 4. 安卓客户端技术栈与开发约定

- **真机优先，禁用本地模拟器**：调试和验收安卓应用时，一律直接连接用户的安卓真机（USB 或无线 ADB），不在 Mac 上启动 Android 模拟器。
- **产品定位与联网架构**：专注安卓单端体验；应用直接连接北京科技大学统一身份认证、本研一体教务系统与校园网，不依赖本项目 FastAPI 后端，用户凭证与业务数据仅保存在手机本地。
- **核心技术栈**：
  - 语言与界面：Kotlin + Jetpack Compose + Material 3（统一设计体系、流畅交互动效、完整浅色/深色模式与动态取色支持）。
  - 页面路由与架构：单 Activity + Navigation Compose + 按功能分模块的 MVVM / 单向数据流（UDF）。
  - 离线缓存与本地存储：Room（课表、成绩、考试、通知等结构化离线缓存，实现秒开与无网可读）+ DataStore（轻量偏好设置）+ Android Keystore 加密存储（持久化保存登录态）。
  - 网络与认证：OkHttp + 持久化 Cookie 管理 + 系统 WebView 登录容器（承载统一认证与扫码/短信登录）+ Kotlinx Serialization。
  - 体积与启动优化：控制三方依赖数量，避免引入重型通用库；发布构建启用 R8 代码压缩与资源缩减。
- **本地验证与构建**：
  ```bash
  cd android
  ./gradlew checkAndroidGuardrails testDebugUnitTest
  ./gradlew assembleDebug
  ./gradlew assembleRelease
  ```
  - `:app:checkAndroidGuardrails`（实现于 `android/scripts/check_guardrails.py`）已自动挂入 Gradle 的 `check` 与 `testDebugUnitTest`，每次本地跑测试都会同步执行。确需临时豁免单行规则时，必须在违规行或紧邻上一行写明 `// guardrail-allow(<RULE_ID>): reason=<原因> expires=YYYY-MM-DD owner=<确认人>`（过期或缺少字段会自动报错）。
  - 自动化测试通过 MockWebServer 与脱敏响应夹具验证解析器、冷启动零 WebView 隔离、后台异步连接回收、会话过期、夏季学期识别、限流退避与选课冲突预检语义；严禁在测试中访问真实学校写接口。
  - 真机验收通过 `adb install -r` 直接安装至用户安卓真机实测。
- **安卓端规则—执行对照表**：

| 规则 / 约束 | 当前执行机制 | 具体落点 |
| --- | --- | --- |
| 冷启动与常规请求不触发系统 WebView / `CookieManager` | 架构消除 + Gradle 自动检查 + 行为回归测试 | `WebViewCookieBridge.kt` 边界隔离 + `NO_COOKIE_MANAGER_OUTSIDE_WEBVIEW_BOUNDARY` + `SessionAndClientTest` 间谍桥接断言 |
| 后台内存回收不阻塞主线程、普通切后台不断开连接 | 架构消除 + Gradle 自动检查 + 行为回归测试 | `MemoryTrimPolicy.kt` 单一异步入口 + `NO_SYNC_CONNECTION_POOL_EVICT` + `MemoryTrimPolicyTest` 线程断言 |
| 应用切换与重建保留原页面、不叠加重复主页面、禁止明文与备份 | Gradle 自动检查 | `MANIFEST_LAUNCH_MODE_AND_SECURITY`（`singleTop`、`usesCleartextTraffic="false"`、`allowBackup="false"`）+ `NAV_CONTROLLER_HOISTED_ABOVE_AUTH` |
| 选课写操作强制 `1/-9/-1` 预检且写操作不自动重试 | Gradle 自动检查 + 行为回归测试 | `SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY` + `CourseSelectionRepositoryTest` |
| 单元测试严禁直连学校真实域名或真实写接口 | Gradle 自动检查 | `NO_LIVE_SCHOOL_NETWORK_IN_TESTS`（强制显式传入 MockWebServer `baseUrl`） |
| 界面禁绝内部版本号标识、禁引重型图标/反射依赖 | Gradle 自动检查 | `NO_INTERNAL_VERSION_IN_UI` + `NO_HEAVY_DEPS` |
| 默认 `RoleCode: 01`、官方 GPA 缺省不自算、夏季学期、月度校历按月对齐、`"无"` 根分组展平、课程级选课解析 | 边界解析统一 + 行为回归测试 | `AcademicParsers` / `CourseSelectionParsers` + `AcademicRepositoryTest` / `CourseSelectionRepositoryTest` / `SessionAndClientTest` |
| 真机优先（不用模拟器）、产品语言汇报、不擅自提交或推送 Git | 仅人工约定 | 依赖工作流判断，无法由静态检查替代 |

## 5. 现有各端验证门禁

- **后端（`backend/`）**：
  ```bash
  uv sync --frozen --group dev
  uv run ruff check app tests scripts
  uv run ruff format --check app/byyt app/models app/api app/services/course_selection_service.py app/services/session_store.py app/services/cookie_store.py tests scripts
  uv run python scripts/export_openapi.py --check
  uv run pytest -q
  ```
- **网页端（`frontend/`）**：
  ```bash
  npm ci
  npm run generate:api
  npm test
  npm run build
  npm run audit:ci
  ```
- **微信小程序（`miniapp/`）**：
  ```bash
  npm ci
  npm test
  npx tsc --noEmit
  npm audit --audit-level=high
  ```

## 6. Git 提交与工作区规范

- 每完成一个完整功能或修复并通过对应验证后，再创建 Git 提交；单个提交只包含一个清晰主题，不混入无关改动。
- 提交信息使用简洁明确的祈使句，准确描述改动内容。
- 未经用户明确要求，不修改历史提交、不强制推送，也不向远端仓库推送。
- 工作区中由用户主动删除或保留的未提交改动，不得擅自恢复或静默提交。
