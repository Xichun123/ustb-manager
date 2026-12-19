# USTB Manager

北京科技大学教务与校园网全端助手：一套纯 Go 共享核心 + 一套极简 React 界面，同时支持**全端本地直连客户端**（macOS / Windows / Linux / Android，零服务端依赖）与**轻量单文件网页服务**。

## 核心能力

- **纯 HTTP 统一身份认证**：支持微信扫码实时状态轮询、短信验证码（带原生滑动拼图校验）与高级 Cookie 导入
- **教务全模块**：今日概览、周课表/总课表、成绩查询（已获学分、课程通过情况、单科成绩与评分组成明细）、考试安排、分页通知公告、月度校历（周一至周日严格对齐）、培养方案与只读学业警示
- **动态选课中心**按教务系统提供的方式和条件筛课。优先显示待选课程，默认收起本次已选和已修通过的课程。搜索时展开匹配分组，可按课程代码查看修读记录。选课和加入购物车前执行冲突预检，写操作不自动重试。
- **校园网管理**：校内直连 / 校外 HTTPS WebVPN 双通道查询余额、流量、在线与绑定设备、月度账单、充值记录及安全解绑
- **离线优先与安全存储**：全端统一纯 Go SQLite 离线缓存与 AES-256-GCM 加密会话存储

## 仓库结构

```text
ustb-manager/
├── core/                  # 唯一共享纯 Go 协议与存储核心（domain / sso / byyt / wifi / storage）
├── internal/app/          # 统一业务门面（会话编排与离线快照回退）
├── main.go                # 多端直连客户端入口（MyGo WebView + 类型安全 TS IPC）
├── cmd/web/               # 轻量单文件网页服务端（Go + Huma OpenAPI 3.1 + embed web/dist）
├── web/                   # 唯一共享极简前端（React 19 + TypeScript + Vite + Tailwind CSS v4）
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
