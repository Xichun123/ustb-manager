# STATUS.md

## 当前进展

- **全站前端设计精修与双主题实机验收完成**：按 `frontend-design-craft` 规范完成三阶段 UI 打磨与 60 组双视口（桌面 / 375px 移动）× 双主题实机验收，收敛设计 Token、圆角与排版层级并严格保持深色 `#000000` 画布；补齐深色实心主按钮、危险操作钮、已结束考试行、课表与通知箭头等局部对比度；优化移动端 44×44px 热区、周课表横向滚动与固定节次列零压字、校园网账单横向滚动及三层选课行防误触交互，并收口验收检出的成绩筛选栏与考试学期框移动端排版、复选框热区、培养方案计数及浅色成功态对比度细项。
- **全站 UX/UI 重塑与实机细节打磨已合入 `main`**：采用 **方案 B（Apple / macOS 通透美学 + Mantine 9）** 完成全站前端重构，清理全仓过度测试，并已修复真实环境联调中暴露的校园网校内直连与校外 WebVPN（`elib.ustb.edu.cn`）双步登录、动态验证码与多端会话接管、单列设备管理与账单布局、通知公告列表排版与居中阅读弹窗，以及安卓端安全区双重叠加导致的顶部留白问题。
- **MyGo 运行时已升级至 `v1.0.0-beta.17` 并清理旧兼容代码**：`go.mod` 与 `web/package.json` 精确锁齐 `v1.0.0-beta.17` / `1.0.0-beta.17`；`web/src/lib/transport.ts` 改用官方 `isMyGo()` 与 `Cancellable.with({ signal })` 原生透传取消至 Go `context.Context`，移除手写运行时探测与 JS 侧假超时包装；移除 CSS `-webkit-app-region` 兼容前缀与 `theme-init.js` 内部桥接探测；`mygo.json` 补齐 `splashDark`。
- **全端验证与构建产物**：9 项架构护栏、Go 竞态单测、56 项前端核心单测、隔离网页 E2E（8 用例）、`mygo vet` 全部通过；macOS（`build/darwin-arm64/北科教务.app` 与 `.dmg`）、Windows / Linux、Android（`build/android/ustb-manager-1.0.0.apk`）及网页服务端（`build/web/ustb-web*`）已全部按 `beta.17` 重建，安卓包已安装至本机直连真机（`PKJ110`）。
- **远端与线上状态**：准备发布 **`v1.1.0`** 正式版本，推送 `main` 与 `v1.1.0` 标签触发 GitHub Actions 五端正式签名发布，并同步更新线上网页版 `https://zio.cc.cd/`。

## 关键决策

- **四工作区 UX 收敛与 Mantine 9 组件体系**：全站桌面端采用顶部液态磨砂居中 4 格分段导航（`日程 · 选课 · 学业 · 校园`）+ 轻量工作区子导航与右上角个人入口，移动端采用 4 格磨砂底栏与底部圆角抽屉；全面引入 `@mantine/core` 与 `@mantine/hooks`（经 CSS `@layer` 与 Tailwind v4 无冲突共存）。
- **全面对齐 MyGo `beta.17` 原生能力，不留旧版兼容分支**：传输层统一走官方 `isMyGo()` 与 `Cancellable.with({ signal })`，标题栏拖拽仅保留 `--app-region`，安卓安全区识别统一读取 `window.mygo.platform`；本地 SQLite 仅存可重登会话与可重建离线缓存，一律使用按行绑定 AAD 的 AES-256-GCM 加密，`user_version` 不符时整库重建。
- **成绩页禁显总 GPA 与专业总排名**：成绩界面与汇总接口仅保留已获学分、通过门数、单科成绩、同课排名与评分组成，严禁展示总绩点或专业总排名（由护栏强制拦截）。
- **选课写操作单一审计入口**：冲突预检（`/Xsxk/cxmtctPd`）与全部选课写接口仅允许出现在 `core/byyt/selection_write.go`，由护栏禁止跨文件调用并强制串行零重试。
- **桌面端延迟初始化本地密钥与数据库**：`main.go` 先完成 IPC 绑定，待 `WhenReady` 真正启动窗口时再打开钥匙串与本地库，确保 `mygo generate` 生成绑定时绝不触碰本机用户数据。

## 已知缺口

- 尚未完成 Windows / Linux 实机与校外真实网络 WebVPN 验收；`beta.17` 安卓包已装入直连真机 `PKJ110`，待亮屏解锁后做最终目视确认。
- macOS 桌面端 E2E（`npm --prefix e2e run test:mac`）待授予本机辅助功能权限后复跑。

## 下一步

1. 在直连安卓真机亮屏确认 `beta.17` 安装包表现，并在 Windows / Linux 实机与校外网络完成余下验收；授权辅助功能后复跑 macOS 桌面 E2E。
2. 确认 Vaultwarden 签名证书备份与 `~/MyResources` 索引同步；获批后推送远端并更新线上 `https://zio.cc.cd/`。
