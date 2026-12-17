# 习知 HabitLearner

> 计划崩了，也能被捞回来。

习知是一个自律 / 习惯养成 / 自我提升的个人工作台：说一句话目标，AI 拆成每天能执行的任务、习惯和复习卡；断更积压时一键重排，把你拉回轨道，而不是只记录失败。

**在线体验：https://habitlearner.cn** ｜ 开源协议 AGPL-3.0

## 功能卖点

- **一句话变计划**：输入目标，生成可执行的每日任务、习惯与复习卡；新手问诊 5 屏生成 7 天启动计划。
- **失控救援**：断更、积压一键重排——别的 App 记录失败，习知拉你回轨道。
- **AI 常驻，不绑架钱包**：规则引擎免费盯节奏（到期/过期、断连、未复盘、复习到期、晨晚攒批提醒），深度生成走 **BYOK**（自带 AI 供应商 Key），无 Key 时规则层兜底，界面明示当前供给模式。
- **学完不会忘**：复习卡按遗忘曲线排期。
- **Notion 式计划编辑器**：块编辑、斜杠菜单、快捷语法、待办与时间线安排。
- **习惯打卡 + 专注计时 + 成长周报**：周报可生成分享卡 PNG。
- **宠物 / Mentor-X 陪伴成长**。
- **数据在自己手里**：自部署、支持导出；上传文件可存本地或 Cloudflare R2。

## 技术栈

- 前端：Vue 3 + Vite + Pinia + Tailwind CSS（`frontend/`）
- 后端：Node.js + Express + Sequelize（`backend/`）
- 数据库：MySQL 8（生产推荐）；本地体验可用 SQLite（见下）
- 对象存储：本地磁盘（默认）或 Cloudflare R2（S3 兼容，可选）

## 自部署

### 前置条件

- Node.js 18+（前端 Vite 5 要求）
- MySQL 8（或本地体验用 SQLite）

### 后端

```bash
cd backend
npm install
cp .env.example .env   # 按注释填真实值，见下方「环境变量」
npm run db:sync        # 初始化表结构
npm start              # 默认 http://localhost:8080，健康检查 GET /health
```

本地无 MySQL 时可用 SQLite 体验（需额外安装驱动，它不在默认依赖里）：

```bash
npm install --no-save sqlite3
# .env 里设 DB_DIALECT=sqlite、DB_STORAGE=./local.sqlite
```

生产环境建议用 PM2 守护（`npm run pm2:start`，配置见 `backend/ecosystem.config.js`）+ Nginx 反代（参考 `backend/nginx.conf`），并把 `NODE_ENV=production`、强随机 `JWT_SECRET` / `ENCRYPTION_KEY` / `AI_PROVIDER_ENCRYPTION_KEY` 填好。

### 前端

```bash
cd frontend
npm install
cp .env.example .env   # 按需修改，见下方「环境变量」
npm run dev            # 开发：默认 http://localhost:3001，/api 自动代理到后端 8080
npm run build          # 生产构建，产物在 frontend/dist/，交给 Nginx 等静态托管
```

后端不在 8080 时，开发启动这样传代理目标（该变量从进程环境读取，写进 `.env` 不生效）：

```bash
VITE_DEV_API_TARGET=http://localhost:18080 npm run dev
```

生产部署时前端与后端建议同域：Nginx 把 `/` 指向 `frontend/dist/`、`/api` 与 `/uploads` 反代到后端，前端 `VITE_API_BASE_URL` 保持默认 `/api` 即可；异域部署则把它填成后端完整地址，并把前端域名加进后端 `ALLOWED_ORIGINS`。

## BYOK 说明（AI 自带 Key）

习知的 AI 分两层，**自部署不需要向任何人付费买额度**：

1. **规则常驻层（免费、无 Key 也工作）**：后端定时扫描到期/过期计划块、习惯断连、未复盘、复习到期，生成干预提醒队列（驾驶舱展示，可执行/忽略）。
2. **生成层（BYOK）**：计划拆解、教练建议等深度生成，调用你自己配置的 AI 供应商。登录后在「AI 供应商设置」里填供应商的 baseURL / API Key / 模型即可；Key 加密落库（`AI_PROVIDER_ENCRYPTION_KEY`），只用于你自己的请求。没填 Key 时生成类功能自动降级为规则兜底，不会报错。

自部署本地模型（如 Ollama）时，供应商 baseURL 指向内网地址会被 SSRF 防护拦截，需在后端 `.env` 显式设 `AI_ALLOW_PRIVATE_BASE_URL=true`（仅在你信任该内网服务时开启）。

## 环境变量

完整清单与注释见 [`backend/.env.example`](backend/.env.example)（代码实际读取的全部变量）与 [`frontend/.env.example`](frontend/.env.example)。必填/常用项：

### 后端（`backend/.env`）

| 变量 | 说明 |
| --- | --- |
| `PORT` / `HOST` / `NODE_ENV` | 服务端口/监听/环境，生产填 `production` |
| `DB_DIALECT` / `DB_HOST` / `DB_PORT` / `DB_USERNAME` / `DB_PASSWORD` / `DB_DATABASE` | 数据库连接（MySQL；SQLite 体验见上） |
| `JWT_SECRET` | 登录令牌密钥，**必填强随机值** |
| `ENCRYPTION_KEY` | 传输混淆密钥（可选）：填则须与前端 `VITE_ENCRYPTION_KEY` 同值；不填不混淆、靠 HTTPS。代码无硬编码兜底密钥，`JWT_SECRET` 未填/占位时后端拒绝启动 |
| `AI_PROVIDER_ENCRYPTION_KEY` | 用户 AI Key 落库加密密钥，建议单独强随机值 |
| `ALLOWED_ORIGINS` / `FRONTEND_URL` | 前端域名（跨域白名单 / 邮件与登录回跳） |
| `ADMIN_EMAILS` | 管理员邮箱，逗号分隔 |
| `EMAIL_*` 或 `RESEND_API_KEY` 等 | 验证码邮件（SMTP 与 Resend 二选一，可选） |
| `STORAGE_DRIVER` + `STORAGE_S3_*` / `STORAGE_PUBLIC_BASE_URL` | 对象存储：默认 `local` 本地磁盘；切 Cloudflare R2 时填齐（准备步骤见 `.env.example` 注释） |
| `JUHE_LOGIN_APPID` / `JUHE_LOGIN_APPKEY` / `JUHE_LOGIN_CALLBACK` | 聚合快捷登录（微信/QQ/GitHub/谷歌，可选；不填仅邮箱/密码登录） |
| `APP_TZ` / `RESIDENT_TZ` / `RESIDENT_SCAN_MINUTES` | 时区与 AI 常驻扫描间隔 |

### 前端（`frontend/.env`，构建时注入，全部对访客公开，勿放密钥）

| 变量 | 说明 |
| --- | --- |
| `VITE_API_BASE_URL` | API 基址，默认 `/api`（同域反代/开发代理） |
| `VITE_MEDIA_BASE_URL` | 媒体对外基址（可选，如 R2 自定义域名） |
| `VITE_ENCRYPTION_KEY` | 与后端 `ENCRYPTION_KEY` 相同的自定义值（仅混淆，非安全边界） |
| `VITE_DEV_API_TARGET` | 仅开发代理目标，命令行传入，见上 |

## 安全提示（自部署必读）

- 真实 `.env` 永不提交到 git（`.gitignore` 已覆盖）；密钥只出现在服务器 `.env` 里。
- 上线前轮换所有强随机密钥；`ENCRYPTION_KEY` / `VITE_ENCRYPTION_KEY` 要么两边同值、要么两边都不填。
- 上传目录、数据库文件、日志不要放进公开仓库或公开桶；R2 私有桶不要绑公开域名。

## 许可证

拟采用 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0-only）。**当前 `LICENSE` 为草案声明，待项目所有者确认后替换为官方全文并正式生效**；确认前请勿按 AGPL-3.0 对外分发。
