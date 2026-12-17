# STATUS.md

## 当前状态总览

`ustb-manager` 已完成**推倒重写**，全面迁移至统一架构（**纯 Go 共享核心 + 一套 React 共享前端**）：
- 旧版 `backend/`（Python FastAPI）、`frontend/`（React + Ant Design 6）、`miniapp/`（微信小程序）、`android/`（独立 Kotlin 客户端）及旧 Docker / CI 配置已清理。
- 新仓单套代码同时交付 **macOS / Windows / Linux / Android 四端本地直连客户端**（零服务端依赖）与 **轻量单文件网页服务**（`cmd/web`，零 cgo 静态二进制，内嵌前端与 OpenAPI 3.1）。

## 已完成模块与实测结果

| 模块 / 产物 | 说明 | 验证状态 |
| --- | --- | --- |
| `core/sso` | 纯 Go 统一身份认证（微信扫码实时状态轮询 + 短信滑动拼图登录） | `go test -race` 通过（离线模拟） |
| `core/byyt` | 本研一体教务客户端与 AES-128-CBC 加密、官方 GPA 口径、夏季学期识别、月度校历周一至周日对齐、`"无"` 根分组展平、只读通知与学业警示、动态选课与强制 `1/-9/-1` 冲突预检（写操作不重试） | `go test -race` 通过（离线模拟） |
| `core/wifi` | 校园网直连 + HTTPS WebVPN（AES-128-CFB 链接转换）登录、设备/账单/缴费查询与 CSRF 安全解绑 | `go test -race` 通过（含与 OpenSSL 对齐校验） |
| `core/storage` | 统一纯 Go SQLite（`modernc.org/sqlite`）+ AES-256-GCM 加密会话存储 + 离线快照与偏好设置 | `go test -race` 通过 |
| `internal/app` | 客户端与网页端共享业务门面（会话编排、离线快照自动回退） | `go test -race` 通过 |
| `web/` | React 19 + TypeScript + Vite + Tailwind CSS v4 极简全功能界面（今日、课表、成绩、考试、通知、校历、培养方案/警示、选课中心、校园网、我的/主题），自动在 MyGo IPC 与 HTTP API 间切换 | Vitest 通过、`tsc --noEmit` 0 错误、构建产物 JS gzip `88 KB` / CSS gzip `7.3 KB` |
| `cmd/web` | 轻量单文件网页服务（Go + Huma v2 OpenAPI 3.1 共 37 条路径 + `//go:embed` 前端 + HttpOnly Cookie；缺密钥拒绝启动） | `go test -race` + 实跑冒烟通过；macOS `12 MB`、Linux amd64 零 cgo `13 MB` |
| 四端直连客户端 | MyGo 打包零服务端直连应用 | 全平台编译通过：macOS `.dmg` `4.8 MB` / `.app` `15.6 MB`；Windows `.exe` `16.6 MB`；Linux `.deb/.rpm/.tar.gz` `6.8 MB`；Android `.apk` `18.7 MB` / `.aab` `8.7 MB` |
| `scripts/check_guardrails.py` | 架构与红线自动检查（测试禁直连真实学校、UI 禁内部版本号、禁重型 UI 依赖、禁接入 MCP/AI、选课写操作强制预检与禁重试） | 5/5 项通过，0 违规 |
| `e2e/` | 基于 `e2e`（Web / macOS Desktop / Android）的全链路自动化界面验收套件，自带隔离脱敏本地模拟上游与临时数据目录隔离（绝不碰本机密钥链与真实学校） | `test:web`（1.7s）与 `test:mac`（1.3s，含真窗口截图检验）均已实测通过；Android 真机目标已就绪 |

## 已完成联调与实测结果

- **真实学校环境只读联调（零写操作）**：
  - 修复并实测通过纯 Go 微信扫码登录（完整实现 `var actionType` / `var locationValue` 两段跳转落地 `byyt.ustb.edu.cn`）与系统密钥链持久化会话恢复；
  - 实测通过全部 16 个教务只读接口（个人信息、学期、教学周上下文、校历、课表、考试、成绩与单科排名、官方 GPA 缺省语义、通知、培养方案、学业警示、选课中心只读查询与日志）；
  - 修复并验证：培养方案补调 `queryMkyq` 拉取模块树、学期下拉由 `"-1/-2/-3"` 规范化为中文完整学年学期名、通知公告支持校内白名单应用内全文阅读与附件/链接提取。
- **全页面真浏览器（Chrome DevTools）自动化 UI 巡检与视觉打磨**：
  - 在隔离脱敏沙箱中完整遍历桌面端（1120×760）、移动端窄屏（390×844）与浅色/深色模式的全部 10 个页面及 3 类弹窗，达到 **0 控制台报错、0 无障碍提示、0 水平溢出**；
  - 修复并复验：公用 `Modal` 锁死底层滚动消除滚动穿透并支持 `Esc` 关闭、固定桌面左侧导航栏、加固 `WifiPage` 与学期字段空值防御及全局 `PageErrorBoundary`、选课中心已选课程防误触、移动端课表横滑时左侧节次列零缝隙粘性固定。
- **真实校内校园网实测与升级**：
  - 接入校内 Dr.COM 认证网关（`202.204.48.66`）免密直读，打开校园网页面即可零密码秒看当前余额、IPv4/IPv6 流量、累计时长与校内 IPv4/IPv6 地址（与浏览器网关页数值精确一致）；
  - 修复自助服务（`zifuwu.ustb.edu.cn`）校内直连失败时被 WebVPN 错误覆盖为“未返回 checkcode”的问题，支持首次登录按页面配置自适应免验证码，并完成已绑定 MAC 设备、月度账单、充值记录二维数组协议与解绑 CSRF 令牌的真机只读验证。
- **五端最新产物均已同步重新构建**：macOS `.app`/`.dmg`、Windows `.exe`、Linux `.deb`/`.rpm`/`.tar.gz`、Android `.apk`/`.aab`、`cmd/web` 静态单文件服务。

## 待完成项

1. **真机与校外网络验证**：连接安卓真机通过 `adb install -r build/android/ustb-manager-1.0.0.apk`（及 `npm --prefix e2e run test:android`）实测移动端体验，以及在校外网络环境下验收 WebVPN 通道。
2. **发布流水线与正式签名**：按需配置 `.github/workflows` 自动门禁、安卓正式签名密钥及 VPS 上 `cmd/web` + Caddy HTTPS 单文件部署。
