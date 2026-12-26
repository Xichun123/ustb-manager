# STATUS.md

## 当前状态总览

北科教务的网页与四端客户端共用 Go 核心和 React 前端。单栏首页、全宽课表与单栏选课中心待确认。首页见[桌面有课日](build/acceptance/today-simplified/chrome-tuesday.png)、[桌面无课日](build/acceptance/today-simplified/chrome-empty.png)及[手机上课中](build/acceptance/today-simplified/390-current.png)。

- **上轮界面** 按 Rex 窗格推荐的免费组合接入 shadcn/ui 与 Magic UI。[13 组桌面和手机实测对照](build/acceptance/shadcn-ui/北科教务界面对照.html)可离线打开，今日、课表、成绩可切换改版前后。历史参考见 [37 张设计稿](design/stitch-local/北科教务_Loop精修版/设计索引.md) 和[上轮实测](design/stitch-local/北科教务_Loop实施验收/)。
- **本地试用** macOS 入口为 `build/darwin-arm64/北科教务.app`。用 Node.js 运行 `design/stitch-local/demo/demo.mjs` 可用内存模拟数据启动网页版。改动前端后须重建 `build/web/ustb-web-darwin`。
- **验收边界** 单栏首页、全宽课表与单栏选课中心仅本地交付，已用模拟数据在本机 Chrome（1440 × 699）和 8 种网页视口验证。上轮双栏首页通过 macOS 真窗口验收，自动回归覆盖 320 至 1440 像素、横屏、浅深色、键盘、失败重试与缓存恢复，见 [70 个状态的无障碍扫描](build/acceptance/shadcn-ui/accessibility.json)。
- [其余平台测试包](build/acceptance/shadcn-ui/platforms/)仍为上轮构建，待实机验证。Android 使用调试签名。

## 教务体验与验证边界

- **首页布局**以今日状态和按日课程为主，课程列表下方保留首条通知及学分明细入口。无侧栏时在下方显示教务快捷入口。首页不再请求成绩汇总，累计学分和通过门数可在成绩页查看。见 `web/src/pages/TodayPage.tsx`。
- **今日首页**先读当前登录账号的本地记录，再向教务更新。只用当天学期信息和对应教学周的个人课表。无有效记录时明确提示暂时无法确认课程。首页各项教务查询把排队和重试计入 6 秒时限，界面最多等待 12 秒便可重试。切换账号后，旧请求不能回写凭证和教务缓存。见 `internal/app/today.go`、`web/src/lib/today.ts` 和对应测试。
- **成绩**保留学分、课程通过情况、单科成绩、单科排名（教务返回 `pm`/`zrs` 时展示）与评分组成。继续按用户要求从界面和汇总接口隐藏此前多人同为第一名的总专业排名和 GPA，忽略旧缓存中的对应汇总值，仍从 `getgpa` 读取已获学分和通过门数。验收截图见 `build/acceptance/grade-view/`。
- **课表**个人、推荐和购物车共用学期、整学期与教学周切换。课表占满内容区，宽屏连堂课格显示教室和教师。点击查看详情，关闭后回到原处。见 `build/acceptance/schedule-full-width/`。首页只查个人课表，离线记录按来源、学期和周次隔离。按学期读取 `/component/queryKbjg`，未排时间的课程单列。官网已核实第 13 节时间，晚课及跨节显示用脱敏数据验证。
- **推荐课表**已在官网只读核对两个学年的春秋四个学期。`queryBjkbcxList` 返回的 `xqN_jc` 缺少格号，官网不展示，即便有起止节次也要跳过。保留有完整格号的简写课程，按 `sksj` 拆出名称和周次。新版单独保存推荐课表，避免离线回退到错误结果。见 `core/byyt/schedule_kinds_test.go` 和 `internal/app/service_test.go`。
- **购物车课表**按学期查询 `queryGwckbcxList`。官网观察时只显示学生与推荐两个标签，购物车接口返回空数组。有课时可在本应用勾选“同时显示已选课”，按来源查看同一时段内各门课的周次。非空购物车及叠加效果仅用脱敏数据验证，未执行真实加课、删课或提交。
- **学业警示**区分未发布、暂无数据、已发布有警示及明确正常。缺少发布状态、警示标记或正常结论所需的统计依据时不显示“学业正常”。
- **选课中心**改为单栏布局，取消右侧购物车与操作记录常驻栏；顶部“购物车”标签仅在当前分类非空时显示门数与学分（窄屏显门数），列表底部保留最近操作与“全部日志”入口。支持空闲时间筛课（每页 100 条）、按待选/本次已选/已修通过分组及历次成绩核查，已修默认折叠，再次选课须确认并预检且写操作不自动重试。见 `build/acceptance/selection-single-column/` 与 `build/acceptance/selection-history/`。
- **培养方案**按模块分页与学分类别展示课程及归属，并由 `cj`/`xscj` 推导已获得/未获得/未通过状态（不回传原始成绩）用于弹窗分组与三态筛选。官网核对 2024 级方案确认 `queryBxkqk` 返回全零且 `queryXflbyq1` 含嵌套类别，故零值总览回退展示 `getgpa` 已获学分/门数与类别达标进度（不对类别学分求和）。见 `core/byyt/progress_courses.go`。
- **共享前端**沿用冷白底、蓝色选中态和无装饰性单侧色条的浅深主题。今日可按日查课、直接读通知和查看学分明细。宽屏用居中弹窗查看课程，成绩保留右侧预览。手机用底部弹层，正文可独立滚动。底栏依次为今日、课表、成绩、校园网、我的。Loop `CV6H9MoC6yE` 提供了 7 份初始补丁。
- **交互回归**见 `e2e/tests/web.e2e.ts` 和 `e2e/tests/mac.e2e.ts`。登录错误按方式保留，短信拼图提示在手动换图时清除。跨屏课表、购物车逐门预检、冲突拦截与失败后不重试均已验证。
- Chrome 和 macOS 真窗口模拟断网，切回“今日”约 0.1 秒显示缓存课表，约 6 秒后能重试。截图见 `build/acceptance/today/`，课表叠加和切换见 `build/acceptance/schedules/`。

## 模块与验证入口

| 模块 / 产物 | 说明 | 验证状态 |
| --- | --- | --- |
| `core/sso` | 纯 Go 统一身份认证（微信扫码实时状态轮询 + 短信滑动拼图登录） | `go test -race` 通过（离线模拟） |
| `core/byyt` | 本研一体教务客户端与 AES-128-CBC 加密、成绩与学分统计、夏季学期识别、月度校历周一至周日对齐、`"无"` 根分组展平、只读通知与学业警示、动态选课、修读状态分组与历史成绩、强制 `1/-9/-1` 冲突预检（写操作不重试） | `go test -race` 通过（离线模拟） |
| `core/wifi` | 校园网直连 + HTTPS WebVPN（AES-128-CFB 链接转换）登录、加密记住密码摘要与免验证码自动续期、设备/账单/缴费查询与 CSRF 安全解绑 | `go test -race` 通过（含与 OpenSSL 对齐校验） |
| `core/storage` | 统一纯 Go SQLite（`modernc.org/sqlite`）+ AES-256-GCM 加密会话存储 + 离线快照与偏好设置 | `go test -race` 通过 |
| `internal/app` | 客户端与网页端共享业务门面（会话编排、离线快照自动回退） | `go test -race` 通过 |
| `web/` | React、TypeScript、Vite 和 Tailwind CSS 共享界面，自动切换 MyGo 本地调用与网页请求 | Vitest 23 项测试、类型检查与生产构建通过 |
| `cmd/web` | 单文件网页服务，内嵌可交互界面，缺少会话密钥拒绝启动 | 实跑与测试通过，导出的 OpenAPI 包含 42 条路径 |
| 四端直连客户端 | MyGo 本地直连应用（`ustb-manager`，包名 `com.xichun.ustbmanager`） | 四端构建通过。CI 发版启用 Android 正式签名（别名 `ustbmanager`，SHA-256 见 `.github/workflows/release.yml`）与自动验签 |
| `scripts/check_guardrails.py` | 架构与红线自动检查（测试禁直连真实学校、UI 禁内部版本号、禁重型 UI 依赖、禁接入 MCP/AI、选课写操作强制预检与禁重试） | 5/5 项通过，0 违规 |
| `e2e/` | 使用隔离脱敏模拟上游和临时数据目录 | `test:web` 通过，覆盖课表按需打开详情及焦点恢复、单栏选课中心与按分类同步购物车摘要。含最新单栏选课的 macOS 应用已构建，自动化工具缺少辅助功能权限，待授权后复跑 `test:mac`。Android 真机待验收 |

## 既有联调覆盖范围

- 学校真实环境曾只读核对微信扫码、会话恢复和 16 项教务查询，覆盖学期、课表、考试、成绩、通知、培养方案、选课等。通知正文仅从允许的校内来源加载。
- 校内 Dr.COM 网关的余额与流量曾与官网只读对照。校园网自助服务已验证免验证码分支、设备、账单、充值记录及解绑前令牌读取，未执行真实解绑。

## 待完成项

1. 后续如获真实账号联调授权，用最新版客户端只读复核首页同步、推荐课表、警示状态、选课分组与修读记录、培养方案明细。等真实购物车已有排课时，再核对接口参数、非空返回字段及对照效果。
2. 连接安卓真机后按 `AGENTS.md` 验收移动端体验。另需在 Windows 和 Linux 实机验收，并在校外网络环境下验收 WebVPN 通道。
3. 确认 Vaultwarden 证书备份与 `~/MyResources` 索引同步；线上网页版已迁至 `https://zio.cc.cd/`（`rn` 原生 `ustb-web.service`），并已挂接至 GitHub 仓库主页。
