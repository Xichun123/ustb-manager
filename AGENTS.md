# AGENTS.md

本文件为 `ustb-manager` 仓库的唯一项目规则与工程约定（不额外维护 `CLAUDE.md` 等副本）。项目动态进展、当前待定决策与下一步安排统一维护在根目录的 [`STATUS.md`](./STATUS.md)。

## 1. 会话启动与进度同步

- 新会话进入本项目时，先阅读 [`STATUS.md`](./STATUS.md) 掌握当前进展与未决事项，再开始动手。
- 每当完成阶段性任务、拍板重要方案、调整范围或产生新交付物时，由 Agent 主动同步更新 [`STATUS.md`](./STATUS.md)。
- 技术选型、环境安装、代码实现、验证与打包全权由 Agent 自主完成；向用户汇报时使用清晰的产品与体验语言，平实准确、自然克制，少抛底层实现细节。

## 2. 仓库架构与技术栈（路线 3B：唯一 Go 核心 + 唯一 React 前端）

- `core/`：唯一共享纯 Go 业务与协议核心（零外部重框架，不依赖界面或服务器）：
  - `core/domain/`：领域模型与统一错误分类。
  - `core/sso/`：北京科技大学统一身份认证纯 HTTP 实现（微信扫码 + 短信拼图滑块验证码）。
  - `core/byyt/`：本研一体教务系统直连客户端与全量解析器（个人档案、学期/校历、课表、成绩与学分汇总、考试、分页通知、培养方案与只读学业警示、动态选课中心与冲突预检）。
  - `core/wifi/`：校园网自助服务直连与校外 HTTPS WebVPN 客户端（余额/流量/设备/账单/充值记录/解绑）。
  - `core/storage/`：全端统一的纯 Go `modernc.org/sqlite` 离线缓存与 AES-256-GCM 加密会话存储。
- `internal/app/` + 根目录 `main.go`：基于 **MyGo（WebView 模式）** 的多端直连客户端（macOS / Windows / Linux / Android），通过类型安全 TS IPC 调用本机 `core/` **直连学校、零服务端依赖**。
- `cmd/web/`：轻量单文件网页服务端（Go `net/http` + Huma v2 自动导出 OpenAPI 3.1 + `//go:embed` 内嵌 `web/dist`），复用同一套 `core/` 与 `core/storage/`，面向浏览器用户提供免安装网页入口。
- `web/`：**唯一共享前端**（React 19 + TypeScript + Vite + Tailwind CSS v4），通过 `src/lib/transport.ts` 自动在 MyGo 本地 IPC 与网页 HTTP API 之间切换。
- `e2e/`：基于 `e2e`（`@e2e-dev/web` / `@e2e-dev/desktop` / `@e2e-dev/mobile`，纯定位器、零模型调用）的跨端全链路界面验收套件，自带隔离脱敏模拟上游 `mock-upstream.mjs`，运行桌面端验收时强制通过 `--data-dir` 与 `--byyt-url/--sso-url/--sis-url` 隔离数据与上游，绝不触碰本机真实密钥链或学校真实账号。
- `scripts/check_guardrails.py`：全仓架构、安全与项目红线自动门禁。
- 本项目不接入 AI 助手能力（不暴露 MCP / Agent 专用接口）。

## 3. 核心业务与安全红线

- **严禁真实写操作测试**：任何自动化测试均不得向学校真实教务系统或校园网发起选课、退课、提交购物车、解绑设备等业务写操作，也不得在单元测试中直连学校真实域名。
- **选课写操作安全语义**：所有选课写操作前必须执行冲突预检（`/Xsxk/cxmtctPd`），严格遵守返回码语义（`1` 无冲突、`-9` 冲突提示、`-1` 禁止操作），且**写操作绝不自动重试**。
- **隐私与凭证脱敏**：严禁将真实账号、密码、短信验证码、Cookie、Session Token、手机号、学号、姓名、成绩或真实响应报文原样提交到仓库或写入日志；测试夹具必须脱敏。
- **凭据加密与会话保护**：本地与服务端会话均使用 AES-256-GCM 加密保存；瞬态 5xx / 网络波动绝不清空已有登录态；网页服务端缺少 `USTB_SESSION_KEY` 时拒绝启动。
- **业务口径一致性**：
  - 成绩页与汇总接口严禁展示总 GPA（绩点）或专业总排名（由 `scripts/check_guardrails.py` 强制拦截），仅保留已获学分、通过门数、单科成绩、同课排名与评分组成。
  - 学期上下文严格区分“行政学期”与“按日期教学学期”（含夏季学期与周次识别）。
  - 选课方式、课程类别、学院、校区以系统动态返回为准，不在界面写死。
  - 默认附带 `RoleCode: 01` 请求头；月度校历严格按请求月份与周一至周日对齐；培养方案自动展平无意义的 `"无"` 根分组。
- **正式交付禁绝内部版本号**：所有界面与正式交付文案中不得出现内部版本号标识。
- **真机优先，禁用本地模拟器**：调试和验收 Android 应用时，一律直连安卓真机（USB/无线 ADB），不在 Mac 启动本地 Android 模拟器。

## 4. 本地验证与构建门禁

```bash
# 1. 架构红线守卫
python3 scripts/check_guardrails.py

# 2. Go 共享核心与服务端测试（含竞态检查）
go test -race -count=1 ./...

# 3. 自动生成 MyGo TS 客户端 + 网页前端类型检查、单元测试与构建
go tool mygo generate
npm --prefix web run test
npm --prefix web run build

# 4. 轻量网页单文件服务端（本机与 Linux 生产二进制）
go build -ldflags="-s -w" -o build/web/ustb-web ./cmd/web
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o build/web/ustb-web-linux-amd64 ./cmd/web

# 5. 四端直连客户端打包
go tool mygo vet .
go tool mygo build -platform darwin/arm64
go tool mygo build -platform windows/amd64,linux/amd64
go tool mygo build -platform android/arm64

# 6. 端到端真实界面与交互验收（隔离脱敏模拟上游，绝不触碰真实学校账号）
npm --prefix e2e run test:web
npm --prefix e2e run test:mac
# 连接安卓真机后可执行：
# npm --prefix e2e run test:android
```

## 5. Git 提交与工作区规范

- 每完成一个完整功能或修复并通过对应验证后，再创建 Git 提交；单个提交只包含一个清晰主题，不混入无关改动。
- 提交信息使用简洁明确的祈使句，准确描述改动内容。
- 未经用户明确要求，不修改历史提交、不强制推送，也不向远端仓库推送。
