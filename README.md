# 北科教务 (USTB Manager)

北京科技大学教务与校园网全端助手：一套纯 Go 共享核心 + 一套 React 界面，同时支持**全端本地直连客户端**（macOS / Windows / Linux / Android，零服务端依赖）与**轻量单文件网页服务**。

## 在线体验与下载安装

- **在线网页版（免安装）**：[https://zio.cc.cd/](https://zio.cc.cd/)
- **客户端下载**：前往 [GitHub Releases](https://github.com/Xichun123/ustb-manager/releases) 下载对应平台安装包与 `SHA256SUMS.txt` 校验文件：

- **macOS**：`ustb-manager-*-arm64.dmg`（Apple Silicon） / `ustb-manager-*-amd64.dmg`（Intel）
- **Windows**：`ustb-manager-setup-*-amd64.exe` 安装程序或 `*-windows-amd64-portable.zip` 便携版
- **Linux**：`.deb` / `.rpm` / `.tar.gz`（amd64 / arm64）
- **Android**：`ustb-manager-*-android-arm64.apk`（正式发布签名，支持后续版本直接覆盖升级）
- **单文件网页服务**：`ustb-web-*`（适合自建至 Linux VPS 或本机局域网免安装访问）

## 核心能力

- **纯 HTTP 统一身份认证**：支持微信扫码实时状态轮询、短信验证码（带原生滑动拼图校验）与高级 Cookie 导入
- **今日与全源课表**：今日首页离线秒开；支持个人课表、推荐课表与购物车课表（可叠加已选课程），提供周次快捷跳转面板、一键回到本周，以及课程卡片直接显示授课教师
- **成绩、考试、通知与校历**：查看已获学分、通过统计、单科成绩、单科排名与评分组成明细；支持考试倒计时卡片、教务通知站内全文阅读与周一至周日对齐的月度校历
- **培养方案与只读学业警示**：按课程模块与学分类别查看计划内/外归属，自动按「未获得学分 / 已获得学分」分组并支持三态筛选；教务未下发总毕业要求学分时自动回退展示官方已获学分与类别达标进度
- **动态选课中心**：按待选、本次已选与已修通过分组，支持空闲时间筛课与历次修读成绩回溯；选课和加入购物车前强制执行冲突预检，写操作绝不自动重试
- **校园网管理**：校内网关免密实时状态；校内直连 / 校外 HTTPS WebVPN 双通道管理设备、账单与充值记录；支持本机加密记住密码与会话过期自动无感续期（不保存明文密码，可随时一键清除）
- **离线优先与安全存储**：全端统一纯 Go SQLite 离线缓存与 AES-256-GCM 加密会话存储

## 仓库结构

```text
ustb-manager/
├── core/                  # 唯一共享纯 Go 协议与存储核心（domain / sso / byyt / wifi / storage）
├── internal/app/          # 统一业务门面（会话编排与离线快照回退）
├── main.go                # 多端直连客户端入口（MyGo WebView + 类型安全 TS IPC）
├── cmd/web/               # 轻量单文件网页服务端（Go + Huma OpenAPI 3.1 + embed web/dist）
├── web/                   # 唯一共享前端（React 19 + TypeScript + Vite + Tailwind CSS v4）
├── e2e/                   # 隔离脱敏模拟上游的跨端端到端界面验收套件
├── .github/workflows/     # CI 门禁与五端自动化签名发版工作流
└── scripts/               # 架构与安全红线自动检查脚本
```

## 开发与验证

### 1. 运行全量门禁与测试

```bash
python3 scripts/check_guardrails.py
go test -race -count=1 ./...
go tool mygo generate
npm --prefix web install
npm --prefix web run test
npm --prefix web run build
```

### 2. 构建四端直连客户端（零服务端依赖）

```bash
go tool mygo vet .
go tool mygo build -platform darwin/arm64
go tool mygo build -platform windows/amd64,linux/amd64
go tool mygo build -platform android/arm64
```

### 3. 构建并运行轻量单文件网页服务

```bash
# 本机运行或交叉编译 Linux 静态单文件部署至 VPS
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o build/web/ustb-web-linux-amd64 ./cmd/web

# 启动前配置 32 字节 Base64 会话主密钥（缺省拒绝启动）
export USTB_SESSION_KEY="$(python3 -c 'import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())')"
export USTB_COOKIE_SECURE=false   # 若尚未配置 HTTPS 反代
./build/web/ustb-web -addr 127.0.0.1:8032 -db ./data/ustb-web.db
```

## License

MIT
