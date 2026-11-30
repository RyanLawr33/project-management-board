# NexusBoard（企业产品线项目管理看板）部署、运维与交接手册

> **文档版本**：v2.0（双模生产架构 · 脱敏通用版）  
> **更新日期**：2026-11-30  
> **核心架构师**：`@Xinlin Luo`  
> **说明**：本文档面向接手二次开发、公网部署与日常运维的团队成员。文档已做完整脱敏处理，**不包含任何真实企业名称、客户线索、私有仓库地址或明文凭证**；所有云端参数均以占位符表示，可直接作为标准实施手册复用。

---

## 一、部署拓扑与核心资产清单

本系统采用「**纯前端静态托管 + Serverless 后端 + 定时保活**」的零成本公网架构，同时保留完整的本地内网 / 自建服务器运行能力：

| 资产类别 | 托管平台 / 形态 | 用途说明 | 权限与安全属性 |
| :--- | :--- | :--- | :--- |
| **公网访问入口** | Netlify（`https://<your-site-name>.netlify.app`） | 托管编译后的纯前端 React SPA 静态产物 `dist/`，自动提供 HTTPS | 公网可打开登录页，未认证状态无法读取任何业务数据 |
| **云端数据库与图床** | Supabase（推荐新加坡等低延迟节点） | 托管 PostgreSQL（`board_store` 表）、Auth 服务端鉴权、Private 私有图片桶（`project-images`） | 开启 RLS 行级安全，仅 `authenticated` 角色可访问 |
| **定时保活任务** | GitHub Actions（建议独立 Private 仓库） | 每 3 天自动向云端健康检查接口发送请求，防止免费实例连续 7 天无流量休眠 | 凭证加密存储在仓库 Actions Secrets 中 |
| **源码仓库** | GitHub（本仓库） | 完整前后端双模源码、云端建表 SQL、迁移与一键发布脚本 | 生产部署建议 Fork 为私有库并配置 `.gitignore` 隔离数据 |
| **本地 / 内网模式** | Node.js / Docker 容器 | 离线或内网环境下直接运行 `server/index.mjs`，零外部云依赖 | 数据落盘至本机 JSON 与 `public/uploads/` |

---

## 二、系统架构与运行原理

### 2.1 公网 Serverless 全链路架构

```mermaid
flowchart LR
    User["团队成员 / 管理层<br/>(PC / 移动端 4G/5G)"] -->|HTTPS 访问| Netlify["Netlify 静态托管<br/>(React SPA 前端)"]
    Netlify -->|1. 团队密码登录| Auth["Supabase Auth<br/>(服务端真鉴权)"]
    Auth -->|下发短期 JWT 会话| Netlify
    Netlify -->|2. 读写项目与待办<br/>携带乐观锁 version| DB["Supabase PostgreSQL<br/>(board_store + RLS 策略)"]
    Netlify -->|3. 批量申请限时链接<br/>1 小时有效 Signed URL| Storage["Supabase Storage<br/>(Private 私有桶 project-images)"]
    Cron["GitHub Actions<br/>(每 3 天定时 Ping)"] -->|健康检查保活| Auth
```

### 2.2 本地 / 云端双模无感切换机制

系统在 [src/api/client.js](src/api/client.js) 中封装了统一的数据与鉴权适配层，业务页面组件（`src/App.jsx`）无需感知底层存储形态：

- **云端 Serverless 模式**：当项目根目录存在 `.env.local`（或构建环境中注入了 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`）时，自动启用 Supabase Auth + PostgreSQL + Private Storage。
- **本地内网模式**：未配置上述环境变量时，自动回落至本地 `/api/projects`、`/api/todos`、`/api/upload` 接口，由共享引擎 [server/storage.mjs](server/storage.mjs) 持久化到本机 JSON 与 `public/uploads/`（本地默认演示密码：`demo2026`）。

> [!TIP]
> 本地开发时，只要根目录保留了有效的 `.env.local`，执行 `npm run dev` 启动的本地页面也会直连云端数据库，实现本地调试与公网环境数据实时互通；移走 `.env.local` 即可立刻切回纯本地离线模式。

---

## 三、核心代码结构与模块字典

```text
<project-root>/
├── src/
│   ├── App.jsx                    # 五层闭环看板主界面（门禁、大盘、部门弹窗、列表、详情、表单、串行保存队列）
│   ├── api/client.js              # 双模数据与鉴权适配层（Auth、乐观锁、私有桶批量签名与保存前路径还原）
│   ├── constants/board.js         # 5 大阶段五色语义体系、业务部门字典、产品分类与演示数据
│   ├── utils/format.js            # 多部门归一化、日期格式化、金额两位小数清洗工具
│   └── utils/csv.js               # 17 列 RFC-4180 CSV 模板、一键导出、UTF-8/GBK 双编码增量导入引擎
├── server/
│   ├── storage.mjs                # 本地模式共享存储引擎（JSON 校验、原子落盘、20 份滚动备份、乐观锁、图床）
│   └── index.mjs                  # 零依赖原生 Node http 生产服务（用于内网部署或迁移自建云服务器）
├── scripts/
│   ├── migrate_images.mjs         # Base64 内嵌图片无损抽离至静态图床脚本（大幅瘦身 JSON 体积）
│   ├── normalize_data.mjs         # 历史业务数据字段规范化清洗脚本
│   ├── migrate_to_cloud.mjs       # 一键将本地业务 JSON 与本地图床批量迁移至 Supabase 的脚本
│   └── deploy_netlify.mjs         # Netlify POSIX 路径 File Digest 一键发布脚本（规避 Windows zip 反斜杠坑）
├── supabase/
│   └── init_memfire.sql           # 云端建表、RLS 行级安全策略与 Private 私有图片桶初始化 SQL
├── .github/workflows/
│   └── keep-alive.yml             # 定时保活模板（每 3 天自动唤醒一次云端实例）
├── Dockerfile / netlify.toml      # 容器化部署与 Netlify SPA 路由重写配置
├── .env.example                   # 云端环境变量配置模板（真实值写入 .env.local）
└── vite.config.js / package.json  # Vite 构建配置、开发中间件与 npm 脚本
```

---

## 四、安全架构与保密红线

### 4.1 四层纵深安全防护
1. **服务端真鉴权（Auth）**：
   - 公网模式前端绝不硬编码任何明文密码；
   - 登录页支持极简单密码交互，前端自动映射到配置账号（`VITE_TEAM_EMAIL`）并交由 Supabase Auth 服务端校验，通过后颁发可自动刷新的短期 JWT 会话。
2. **数据库行级安全（RLS）**：
   - `public.board_store` 表强制开启 RLS，策略仅放行 `authenticated`（已登录）角色读写；
   - 即使外部人员从前端产物中获取了站点 URL 与公开 `anon key`，未通过密码登录时所有数据库请求均会被直接拦截。
3. **私有图床 + 限时签名（Private Bucket）**：
   - `project-images` 存储桶配置为 `public = false`（非公开），匿名直接拼接图片 URL 访问会被服务端直接拒绝；
   - 用户登录拉取项目时，[src/api/client.js](src/api/client.js) 批量调用 `createSignedUrls` 签发 **1 小时有效**的临时签名链接供页面渲染；
   - 每次保存数据前，客户端自动剥离临时 `?token=...`，将其还原为干净的内部引用 `cloud-img:<filename>` 落库，避免过期链接污染数据。
4. **多人并发冲突保护（乐观锁 + 前端串行保存队列）**：
   - 服务端/数据库通过 `version` 字段实现乐观锁校验（更新时原子判断 `WHERE version = expectedVersion`）；
   - 前端将持久化逻辑移出 React `setState` updater，并封装串行保存队列（`inFlight` + `queued` 合并），彻底杜绝 React 19 严格模式双调用或高频点击导致的假 `409` 冲突；仅在确实存在多人同时修改时，弹窗提示「拉取最新数据」或「仍以当前覆盖」。

### 4.2 严禁提交到版本库的敏感项（已纳入 `.gitignore`）
- `.env` / `.env.local`（云端地址与密钥凭证）
- `projects_data.json` / `todos_data.json`（本地真实业务数据）
- `public/uploads/`（本地真实项目示意图）
- `backups/`（本地历史滚动快照）

---

## 五、从零部署上公网完整操作指南

### 5.1 初始化云端后端（Supabase）
1. 登录 Supabase 控制台，新建一个项目（建议选择新加坡等就近区域），记录项目的 **Project URL** 与 **anon public key**。
2. 打开 **SQL Editor**，粘贴并执行仓库中的 [supabase/init_memfire.sql](supabase/init_memfire.sql)，完成以下初始化：
   - 创建 `public.board_store` 键值存储表（含 `version` 乐观锁字段）；
   - 开启 RLS 并配置仅允许 `authenticated` 角色读写的策略；
   - 创建名为 `project-images` 的 **Private** 私有存储桶及鉴权读取策略。
3. 打开 **Authentication → Users → Add user**，创建团队共享登录账号（例如 `team@your-company.internal`）并设置强密码（勾选 Auto Confirm User）。
4. 在项目根目录复制 `.env.example` 为 `.env.local`，填入真实配置：
   ```env
   VITE_SUPABASE_URL=https://<your-project-id>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
   VITE_TEAM_EMAIL=team@your-company.internal
   ```
5. （可选）如果本地已有历史业务数据与图片，可运行迁移脚本一键上云：
   ```bash
   node scripts/migrate_to_cloud.mjs
   ```

### 5.2 前端构建与发布至公网（Netlify）
1. 在 Netlify 控制台新建一个空白站点，记下其 **Site ID**；
2. 若控制台默认开启了团队访问限制（Team protection / SSO login），请在站点设置中将其关闭，否则非 Netlify 团队成员打开网址会被拦截在登录页；
3. 本地执行生产构建，清理无需发布的本地测试图床目录，并写入 SPA 路由重写文件：
   ```powershell
   npm run build
   Remove-Item -Path "dist\uploads" -Recurse -Force -ErrorAction SilentlyContinue
   Set-Content -Path "dist\_redirects" -Value "/* /index.html 200" -NoNewline
   ```
4. 前往 Netlify 控制台 **User settings → Applications → Personal access tokens** 生成短有效期临时 Token，运行仓库内置的发布脚本：
   ```powershell
   $env:NETLIFY_SITE_ID="<your-netlify-site-id>"
   $env:NETLIFY_TOKEN="<your-temporary-token>"
   node scripts/deploy_netlify.mjs
   ```
5. 控制台输出 `"state":"ready"` 即发布成功；**发布完成后建议立即在 Netlify 后台删除该临时 Token**。

> [!WARNING]
> 在 Windows 环境下**切勿**使用 `Compress-Archive` 将 `dist/` 打成 zip 后上传 Netlify。Windows 打包的 zip 内部路径使用反斜杠 `\`，解压至 Linux 边缘节点后会导致 `/assets/*.js` 无法命中并被 SPA 路由回退为 HTML，引发页面白屏。请务必使用 [scripts/deploy_netlify.mjs](scripts/deploy_netlify.mjs)（基于标准 POSIX 正斜杠路径的 File Digest API 上传）。

### 5.3 配置防 7 天休眠定时保活（GitHub Actions）
Supabase 免费实例在连续 7 天无访问时会自动暂停，可通过定时健康检查保活：
1. 新建一个独立的 GitHub **Private** 仓库，放入本仓库中的 [.github/workflows/keep-alive.yml](.github/workflows/keep-alive.yml)；
2. 在该仓库 **Settings → Secrets and variables → Actions** 中添加两个密钥：`VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`；
3. 进入 **Actions** 页面手动触发一次 `Run workflow` 验证绿色通过，此后将每 3 天自动运行一次。
4. **维护注意**：GitHub 对连续 60 天无新提交的仓库可能会自动暂停定时 Workflow，届时只需进入 Actions 页面点击 **Enable workflow** 即可恢复。

---

## 六、日常运维与数据灾备手册

### 6.1 修改团队访问密码（零代码改动、立即生效）
1. 登录 Supabase 控制台 → **Authentication → Users**；
2. 找到团队账号并更新密码保存即可，无需修改源码或重新发布前端。

### 6.2 日常数据备份与迁移
- **业务级一键导出**：在看板「全部项目」列表页点击「导出」，可将当前筛选结果或全量项目导出为 **17 列标准 CSV（UTF-8 BOM 编码，Excel 打开不乱码）** 归档；编辑后的 CSV 可直接通过「同名增量更新」模式导回，自动保留原有示意图与历史进展记录。
- **数据库级恢复**：在 Supabase 控制台 **Table Editor → `board_store`** 可直接查看或备份原始 JSON；本地运行模式下，`backups/` 目录会自动滚动保留最近 20 份历史快照。

### 6.3 常用本地开发与自建部署命令
| 命令 | 作用 |
| :--- | :--- |
| `npm run dev` | 启动本地开发服务（默认端口 `5173`，有 `.env.local` 连云端，无则连本地 JSON） |
| `npm run build` | 执行生产构建，输出静态资源至 `dist/` |
| `npm run start` | 启动零依赖原生 Node 生产服务（托管 `dist/` 与本地 `/api/*`） |
| `npm run start:prod` | 一键构建并启动独立 Node 生产服务 |
| `npm run make-exe` | 打包 Windows Electron 桌面客户端（输出至 `release/`） |

---

## 七、已知边界与后续演进建议

1. **绑定自定义域名（可选）**：如免费托管域名在部分移动网络下访问波动，可在 Netlify 控制台绑定自有域名（自动免费签发 HTTPS 证书）。
2. **升级多账号审计（可选）**：当前默认采用团队单密码极简登录模式。随着组织规模扩大，可在 Supabase Auth 为每位成员开设独立账号，并在项目更新时自动记录 `updatedBy` 操作人轨迹。
3. **前端视图组件化拆分（可选）**：目前常量、工具函数、CSV 引擎与双模 API 层均已独立解耦；后续高频迭代时，可将 `src/App.jsx` 中的决策大盘、部门下钻弹窗、项目详情页进一步拆分为独立子组件。
4. **无缝迁移至私有云服务器**：若未来需要部署到企业内网或自有云服务器，只需直接使用本仓库内置的 [Dockerfile](Dockerfile) 或 `npm run start:prod`，无需改动前端业务代码即可 0 成本切回自建服务器架构。
