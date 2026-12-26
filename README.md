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

- **纯 HTTP 统一身份认证**：支持微信扫码实时状态轮询、短信验证码（带原生滑动拼图校验）与高级 Cookie 导入；未登录教务亦可直接进入校园网页面
- **今日首页与全宽课表**：今日首页离线秒开，支持上课中实时进度提示与课间时间线；全宽课表支持个人课表、推荐课表与购物车课表（可叠加已选课程），提供周次快捷跳转、一键回到本周、课程信息一键复制与一键导出标准 `.ics` 日历
- **成绩、考试、通知与校历**：成绩页展示已获学分、通过门数、单科成绩、同课排名（含百分比）与评分组成明细，支持防抖搜索与多维排序；考试页支持待考置顶、考场座位一键复制与导出 `.ics` 考试日程；教务通知支持站内全文阅读（兼容 GBK 页面与 PDF 附件识别）；月度校历按周一至周日对齐并智能匹配历史学期月份
- **培养方案与只读学业警示**：按课程模块与学分类别查看计划内/外归属，支持「仅看未达标」过滤与学分缺口提示，自动按「未获得学分 / 已获得学分」分组并支持三态筛选；教务未下发总毕业要求学分时自动回退展示官方已获学分与类别达标进度
- **动态选课中心**：单栏高效筛选（空闲时段、仅看有余量、排序），按待选、本次已选与已修通过分组并支持历次修读成绩回溯，购物车支持一键跳转课表核对周次；直选、加入购物车与提交购物车均在核心层强制执行冲突预检，写操作绝不自动重试
- **校园网管理**：支持校内网关免密实时状态（客户端直连模式）及校内直连 / 校外 HTTPS WebVPN 快速切换；并行拉取设备、近 3 年月账单与充值记录，支持 IP/MAC 一键复制、加密记住密码、会话过期自动无感续期与安全解绑确认
- **全端体验与安全保障**：支持 `⌘K / Ctrl+K` 全局快捷跳转与外观切换、深浅色首帧防闪白与页面按需懒加载；全端统一纯 Go SQLite 加密会话与加密离线快照；网页服务端内置安全响应头、CSP、跨站请求防护、令牌桶限流、预压缩静态资源与强 ETag 缓存

## 仓库结构

```text
ustb-manager/
├── core/                  # 唯一共享纯 Go 协议与存储核心（domain / sso / byyt / wifi / storage）
├── internal/app/          # 统一业务门面（并发隔离、缓存池与离线快照回退）
├── main.go                # 多端直连客户端入口（MyGo WebView + 类型安全 TS IPC）
├── cmd/web/               # 轻量单文件网页服务端（Go + Huma OpenAPI 3.1 + embed web/dist）
├── web/                   # 唯一共享前端（React 19 + TypeScript + Vite + Tailwind CSS v4）
├── e2e/                   # 隔离脱敏模拟上游的跨端端到端界面验收套件
├── .github/workflows/     # CI 门禁与五端自动化签名发版工作流
└── scripts/               # 架构、安全与体验红线自动检查脚本
```

## 开发与验证

### 1. 运行全量门禁、单测与隔离 Web E2E

```bash
python3 scripts/check_guardrails.py

# 前端依赖、单元测试与生产构建
npm --prefix web ci
npm --prefix web run test
npm --prefix web run build

# 隔离数据目录同步 MyGo TypeScript 绑定并校验（不触碰本机钥匙串与本地数据）
tmp_dir="$(mktemp -d)" && USTB_DATA_DIR="$tmp_dir" go tool mygo generate && rm -rf "$tmp_dir"

# Go 静态检查、竞态单元测试与 MyGo 配置校验
go vet ./...
go test -race -count=1 ./...
go tool mygo vet .

# 隔离脱敏模拟上游的无头 Web 端到端验收（不触碰学校真实域名与账号）
npm --prefix e2e ci
npm --prefix e2e run test:web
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
# 本机构建（先确保已执行 npm --prefix web run build）
go build -ldflags="-s -w" -o build/web/ustb-web ./cmd/web

# 或交叉编译 Linux 静态单文件部署至 VPS
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o build/web/ustb-web-linux-amd64 ./cmd/web

# 启动前配置 32 字节 Base64 会话主密钥（缺省拒绝启动）
export USTB_SESSION_KEY="$(python3 -c 'import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())')"
export USTB_COOKIE_SECURE=false   # 本机纯 HTTP 调试可设为 false；HTTPS 反代后保持 true
./build/web/ustb-web -addr 127.0.0.1:8032 -db ./data/ustb-web.db
```

常用网页服务端环境变量（完整示例见 [`.env.example`](./.env.example)）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `USTB_SESSION_KEY` | 无（必填） | 32 字节 Base64 加密主密钥，缺失或格式非法拒绝启动 |
| `USTB_WEB_ADDR` | `127.0.0.1:8032` | HTTP 监听地址 |
| `USTB_WEB_DB` | `./data/ustb-web.db` | SQLite 数据文件路径 |
| `USTB_COOKIE_SECURE` | `true` | 开启 Secure Cookie 与 HSTS（HTTPS 反代后保持 `true`） |
| `USTB_SESSION_TTL` | `30d` | 浏览器会话滑动有效期（支持 Go 时长或 `Nd` 天数） |
| `USTB_TRUSTED_PROXIES` | 空 | 可信反代 IP/CIDR 列表（如本机 Caddy 填 `127.0.0.1,::1`） |
| `USTB_RATE_LIMIT_AUTH` | `20:10` | 认证挑战接口限流（`<每分钟次数>:<突发容量>`） |
| `USTB_RATE_LIMIT_API` | `240:60` | 常规业务 API 限流（`<每分钟次数>:<突发容量>`） |
| `USTB_EXPOSE_OPENAPI` | `false` | 是否公开 `/openapi.*` 与 `/schemas/*`（`-print-openapi` 始终可用） |
| `USTB_ENABLE_LOCAL_WIFI_PORTAL` | `false` | 服务端默认禁用宿主机校内网关直探，防止公网超时与宿主机状态泄露 |

## License

MIT
