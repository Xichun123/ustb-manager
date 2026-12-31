# STATUS.md

## 当前进展

- **全站前端设计精修与双主题实机验收完成**：按 `frontend-design-craft` 规范完成三阶段 UI 打磨与 60 组双视口（桌面 / 375px 移动）× 双主题实机验收，收敛设计 Token、圆角与排版层级并严格保持深色 `#000000` 画布；补齐深色实心主按钮、危险操作钮、已结束考试行、课表与通知箭头等局部对比度；优化移动端 44×44px 热区、周课表横向滚动与固定节次列零压字、校园网账单横向滚动及三层选课行防误触交互，并收口验收检出的成绩筛选栏与考试学期框移动端排版、复选框热区、培养方案计数及浅色成功态对比度细项。
- **全站 UX/UI 重塑与实机细节打磨已合入 `main`**：采用 **方案 B（Apple / macOS 通透美学 + Mantine 9）** 完成全站前端重构，清理全仓过度测试，并已修复真实环境联调中暴露的校园网校内直连与校外 WebVPN（`elib.ustb.edu.cn`）双步登录、动态验证码与多端会话接管、单列设备管理与账单布局、通知公告列表排版与居中阅读弹窗，以及安卓端安全区双重叠加导致的顶部留白问题。
- **MyGo 运行时已升级至 `v1.0.0-beta.19` 并全面迁用原生能力**：`go.mod` 与 `web/package.json` 精确锁齐 `v1.0.0-beta.19` / `1.0.0-beta.19`；`main.go` 移除手写数据目录与 macOS 专属红绿灯坐标，全面采用原生 `App.Path(PathUserData)` / `App.SetPath`、全桌面 `TitleBarHidden` + `TitleBarHeight: 56`、`StateKey` 窗口状态持久化、单实例锁（隔离模式自动豁免）、`OnWindowAllClosed` / `OnActivate` / `OnQuit` / `OnRenderProcessGone` 生命周期、`DMABUFRendererAuto` 与严格 `mygo.Secrets` 凭据语义（仅隔离模式或平台返回 `ErrUnsupported` 时回退本地 0600 密钥文件）；前端对齐 `--mygo-titlebar-inset-left/right`、`--mygo-titlebar-height` 与 `mygo-runtime` 的 `preferences()` / `onPreferences()` 降低透明度偏好。
- **全端验证与构建产物**：9 项架构护栏、Go 竞态单测、56 项前端核心单测、隔离网页 E2E（8 用例）、隔离 macOS 桌面 E2E（1 用例，含原生标题栏红绿灯居中目视确认）、`mygo vet` 全部通过；macOS（`build/darwin-arm64/北科教务.app` 与 `ustb-manager-1.1.0-arm64.dmg`）、Windows / Linux、Android（`build/android/ustb-manager-1.1.0.apk` / `.aab`）及网页服务端（`build/web/ustb-web*`）已全部按 `beta.19` 重建，安卓 `1.1.0` 安装包已在直连真机（`PKJ110`）完成安装与亮屏冷启动实机确认。
- **远端与线上状态**：已完成 **`v1.1.1`** 本地版本号、发版日志与发布前验证，待确认推送 `main` 与 `v1.1.1` 标签以触发 GitHub Actions 五端正式签名发布，并按需同步更新线上网页版 `https://zio.cc.cd/`。

## 关键决策

- **四工作区 UX 收敛与 Mantine 9 组件体系**：全站桌面端采用顶部液态磨砂居中 4 格分段导航（`日程 · 选课 · 学业 · 校园`）+ 轻量工作区子导航与右上角个人入口，移动端采用 4 格磨砂底栏与底部圆角抽屉；全面引入 `@mantine/core` 与 `@mantine/hooks`（经 CSS `@layer` 与 Tailwind v4 无冲突共存）。
- **全面对齐 MyGo `beta.19` 原生能力，不留旧版兼容分支**：数据目录、窗口状态、单实例锁、全桌面隐藏标题栏、系统凭据库、取消透传与系统降低透明度偏好一律直用 MyGo 原生 API；仅因 `beta.19` 安卓端 `HostImpl.kt` 仍未 consume `WindowInsets` 而 `WebWindow.kt` 已通过 margin 缩进 WebView，保留基于原生 `window.mygo.platform === "android"` 的 CSS 安全区清零以避免双重留白；本地 SQLite 仅存可重登会话与可重建离线缓存，一律使用按行绑定 AAD 的 AES-256-GCM 加密，`user_version` 不符时整库重建。
- **成绩页禁显总 GPA 与专业总排名**：成绩界面与汇总接口仅保留已获学分、通过门数、单科成绩、同课排名与评分组成，严禁展示总绩点或专业总排名（由护栏强制拦截）。
- **选课写操作单一审计入口**：冲突预检（`/Xsxk/cxmtctPd`）与全部选课写接口仅允许出现在 `core/byyt/selection_write.go`，由护栏禁止跨文件调用并强制串行零重试。
- **桌面端延迟初始化本地密钥与数据库**：`main.go` 先完成 IPC 绑定，待 `WhenReady` 真正启动窗口时再打开钥匙串与本地库，确保 `mygo generate` 生成绑定时绝不触碰本机用户数据。

## 已知缺口

- 尚未完成 Windows / Linux 实机与校外真实网络 WebVPN 验收。

## 下一步

1. 在 Windows / Linux 实机与校外网络完成余下验收。
2. 确认 Vaultwarden 签名证书备份与 `~/MyResources` 索引同步；获批后推送远端并更新线上 `https://zio.cc.cd/`。
