# STATUS.md

## 当前状态总览

北科教务共用唯一纯 Go 核心（`core/`、`internal/app/`）与唯一 React 前端（`web/`），同时交付四端直连客户端与单文件网页服务（`cmd/web/`）。

- **本地最新产物**：macOS 应用 `build/darwin-arm64/北科教务.app`、Windows / Linux 安装包与网页服务 `build/web/ustb-web`、`build/web/ustb-web-darwin`、`build/web/ustb-web-linux-amd64` 已按重构后代码重建；本机未装 Android SDK，安卓包本轮未本地重建（CI 发版启用正式签名构建）。
- **交付与线上边界**：线上网页入口为 `https://zio.cc.cd/`（`rn` 原生 `ustb-web.service`）；本轮改动与构建仅在本地完成，尚未推送远端或同步上线。
- **前端性能与防闪白**：10 路由懒加载，首屏主业务包约 74 kB（gzip 约 24 kB），头图 `web/public/campus-autumn.webp` 压至 119 KB；外置 `web/public/theme-init.js` 配合无 `'unsafe-inline'` 的严格 CSP，浅/深色刷新首帧零闪白。
- **服务端安全加固**：`cmd/web/` 启用 `http.NewCrossOriginProtection()`、严格安全头、缺/错 `USTB_SESSION_KEY` 拒启、O(1) LRU 限流、多行 `X-Forwarded-For`、扫码并发保护与 Cookie 轮换、预压缩静态资源，默认关闭公开 OpenAPI 与宿主机网关探测。
- **本地加密存储**：全端采用 `modernc.org/sqlite` 单写多读 WAL 池，会话与快照一律按行绑定 AAD 的 AES-256-GCM 加密，桌面端已有数据库时禁止静默覆盖主密钥。已移除旧格式兼容路径：库结构版本不符时整库重建（用户需重新登录一次，离线缓存重新积累）。
- **代码结构（本轮重构）**：网页接口经 `handle`/`handleOK` 统一注册（`cmd/web/routes*.go`），前端 `web/src/lib/transport.ts` 以单一 `call` 分派本地 IPC 与 HTTP；选课写操作集中在 `core/byyt/selection_write.go` 并由护栏限定；`App`、课表、成绩、登录页拆分为 `web/src/app/` 与 `pages/{schedule,grades,login}/` 下的钩子与子组件；快照缓存键由 `internal/app/cache_keys.go` 统一管理。

## 教务与校园网最新能力与边界

- **首页与快捷导航**：单栏今日首页优先秒显账号离线缓存（单请求 6 秒预算、最多 12 秒可重试，切账号隔离旧响应），展示上课进度、按日课程、首条通知弹窗与学分入口；支持 Hash 路由与 `⌘K / Ctrl+K` 快捷跳转及主题切换（`web/src/pages/TodayPage.tsx`、`web/src/lib/navigation.ts`）。
- **全宽课表与导出**：个人/推荐/购物车共用学期与周次切换；`1440×699` 一屏显示 1–10 节且左侧 1–13 节时间轴零溢出，支持课程复制与 `.ics` 导出（`web/src/pages/schedule/ScheduleGrid.tsx`、`web/src/lib/ics.ts`）；支持第 13 节与未排时间课。推荐课表跳缺格号 `xqN_jc` 独立缓存；购物车叠加已选课对照（非空购物车与晚课仅脱敏验证）。
- **选课中心**：单栏布局，顶部“购物车”仅当前分类非空时显门数与学分（窄屏显门数），底部保留最近操作与日志入口；支持选课公告、空闲筛课、「仅看有余量」、已修分组与历次成绩核查、购物车直达 `#schedule` 叠加对照；修复跨分类退课 `xkfsdm` 传递；直选/加购/提交强制 `/Xsxk/cxmtctPd` 预检（`1/-9/-1`）且串行零重试（`core/byyt/selection_write.go`）。
- **成绩**：保留已获学分、通过门数、单科成绩、同课排名（含百分位，仅返回 `pm`/`zrs` 时展示）与评分组成，支持搜索与多维排序；**界面与汇总接口严禁展示总 GPA 与总专业排名**并固化为护栏（`web/src/pages/GradesPage.tsx`、`web/src/pages/grades/`）。
- **考试、通知与校历**：考试待考置顶并支持 `.ics` 导出（`web/src/pages/ExamsPage.tsx`）；通知全文含校内域名白名单与 DNS 私网拦截防 SSRF（`core/byyt/notice_article.go`）；校历按周一至周日对齐。
- **培养方案与警示**：自动展平 `"无"` 根分组，支持「仅看未达标」缺口筛选（对齐教务未通过标记）与成绩推导三态筛选（不回传原成绩）；零值总览回退 `getgpa` 已获学分与类别进度，不对嵌套类别求和（`core/byyt/progress_courses.go`）。学业警示区分四态，缺依据不显“学业正常”。
- **登录与免登校园网**：微信扫码防前台中断与并发竞态，短信滑块 `320px` 不越界；支持免登教务直查 `#wifi`，首次直达 `#wifi` 遇到直连挂起时立即可切「校外 WebVPN」并拉验证码（`web/src/pages/wifi/useWifiSession.ts`、`core/wifi/`）；并行查设备/账单/缴费，支持加密记住密码、免验证码续期与强制 CSRF 单次解绑（零重试）。

## 模块与验证入口

| 模块 / 入口 | 覆盖内容 | 验证状态 |
| --- | --- | --- |
| `scripts/check_guardrails.py` | 架构、安全与体验红线（禁真域、禁内部版本号、禁重型依赖与 AI/MCP、写操作预检/CSRF 零重试、依赖锁定、服务端安全、禁密钥、成绩零 GPA/总排名） | 9 项全绿，0 违规 |
| `core/` + `internal/app/` | 认证、教务、校园网直连/WebVPN、SQLite 加密读写池、业务门面并发隔离与缓存池 | `go vet` / `mygo vet` 零告警；`go test -race` 80 用例 / 8 包全绿（离线模拟） |
| `cmd/web/` | 单文件网页服务、安全头与严格 CSP、限流、扫码并发保护、预压缩静态资源 | `go test -race` 与实跑通过；OpenAPI 3.1 共 42 路径；三平台二进制已同步 |
| `web/` | React / TypeScript / Vite / Tailwind CSS 前端、懒加载、Hash 路由与 `⌘K` | Vitest 70 用例 / 12 文件、`tsc --noEmit` 与生产构建通过；`web/src/lib/mygo.ts` 零漂移 |
| 四端直连客户端 | MyGo 本地应用（`main.go`，包名 `com.xichun.ustbmanager`），CI 发版见 `.github/workflows/release.yml` | macOS / Windows / Linux / Android 四端构建通过；CI 启用 Android 正式签名（别名 `ustbmanager`）与验签 |
| `e2e/` | 隔离现编 `cmd/web` + 脱敏 `e2e/mock-upstream.mjs` 跨端回归 | 并行网页 E2E 4 文件 / 9 用例全绿；独立无头多视口（1440×699 / 390×844 / 320×568）浅深主题 0 CSP 违规 / 0 意外报错；`e2e/tests/mac.e2e.ts` 与安卓真机待实测 |

## 既有真实只读联调范围

- 曾于真实校内环境只读核对微信扫码、会话恢复、16 项教务查询（含 2024 级培养方案与两学年四学期推荐课表），以及 Dr.COM 余额/流量、校园网免验证码分支、设备/账单/缴费与解绑前 CSRF 读取（均未执行真实写操作）。

## 待完成项

1. **真实账号只读联调复核**：获授权后用最新构建只读复核首页同步、推荐课表、学业警示、选课分组与历次修读、培养方案缺口及非空购物车叠加对照（严禁真实写操作）。
2. **多端实机与校外网络验收**：直连安卓真机验收移动端体验；在 Windows / Linux 实机验收桌面客户端；在校外真实网络验证校园网 WebVPN 通道。
3. **macOS 桌面 E2E 复跑**：授予本机辅助功能权限后复跑 `npm --prefix e2e run test:mac`。
4. **证书备份与上线收尾**：确认 Vaultwarden 签名证书备份与 `~/MyResources` 索引同步；获批后再推送远端并更新线上 `https://zio.cc.cd/`。
