# STATUS.md

## 当前进展

- **本地代码与门禁**：已完成去兼容重构与代码瘦身，9 项架构护栏、Go 竞态单测、前端单测与生产构建、隔离无头网页 E2E（9 用例）全部通过。
- **本地构建产物**：macOS（`build/darwin-arm64/北科教务.app`）、Windows / Linux 安装包及网页服务端（`build/web/ustb-web`、`ustb-web-darwin`、`ustb-web-linux-amd64`）已按最新代码重建。
- **远端与线上状态**：所有改动仅在本地提交，尚未推送远端，也未同步至线上 `https://zio.cc.cd/`（`rn` 上 `ustb-web.service`）。

## 关键决策

- **不留旧版兼容与迁移代码**：本地 SQLite 仅存可重登会话与可重建离线缓存，一律使用按行绑定 AAD 的 AES-256-GCM 加密；`user_version` 不符时直接整库重建（升级后重新登录一次），不维护旧格式兼容分支。
- **成绩页禁显总 GPA 与专业总排名**：成绩界面与汇总接口仅保留已获学分、通过门数、单科成绩、同课排名与评分组成，严禁展示总绩点或专业总排名（由护栏强制拦截）。
- **选课写操作单一审计入口**：冲突预检（`/Xsxk/cxmtctPd`）与全部选课写接口仅允许出现在 `core/byyt/selection_write.go`，由护栏禁止跨文件调用并强制串行零重试。
- **桌面端延迟初始化本地密钥与数据库**：`main.go` 先完成 IPC 绑定，待 `WhenReady` 真正启动窗口时再打开钥匙串与本地库，确保 `mygo generate` 生成绑定时绝不触碰本机用户数据。

## 已知缺口

- 本机未安装 Android SDK，本轮未在本地重建安卓包（CI 发版走正式签名构建）。
- 重构后的最新构建尚未完成真实账号只读联调、Windows / Linux / Android 实机验收与校外真实网络 WebVPN 验证。
- macOS 桌面端 E2E（`npm --prefix e2e run test:mac`）待授予本机辅助功能权限后复跑。

## 下一步

1. 获授权后用最新构建完成真实账号只读联调复核（严禁任何真实写操作）。
2. 直连安卓真机并在 Windows / Linux 实机及校外网络完成多端验收，授权辅助功能后复跑 macOS 桌面 E2E。
3. 确认 Vaultwarden 签名证书备份与 `~/MyResources` 索引同步；获批后推送远端并更新线上 `https://zio.cc.cd/`。
