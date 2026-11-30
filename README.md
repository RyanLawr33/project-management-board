# NexusBoard — 企业级五层闭环项目管理看板

> **Author**: `@Xinlin Luo`  
> 一套从零到一演进的轻量级 B 端项目管理与可视化决策看板，覆盖**本地内网协同**与**零成本公网 Serverless 部署（Supabase + Netlify）**双模架构。  
> *(本公开仓库为作品集与架构经验展示版，所有业务部门、项目线索、供应商与图片数据均已彻底脱敏，内置纯虚构演示数据，本地演示密码：`demo2026`)*

> [!IMPORTANT]
> **📘 新手必读：完整部署、公网搭建与运维交接手册 → [点击查看 HANDOVER.md](./HANDOVER.md)**  
> 涵盖 **Supabase 建表与私有图床配置**、**Netlify 公网发布（避开 Windows zip 白屏坑）**、**GitHub Actions 防 7 天休眠保活**、**四层安全策略**与 **Docker 私有化部署** 完整步骤。

### ⚡ 快速上手（本地体验 / 公网部署）

| 使用场景 | 核心步骤 | 详细文档 |
| :--- | :--- | :--- |
| **1. 本地 1 分钟体验** | `npm install` → `npm run dev` → 浏览器打开 `http://localhost:5173`（演示密码：`demo2026`） | [本地开发与自建部署命令](./HANDOVER.md#63-常用本地开发与自建部署命令) |
| **2. 零成本部署上公网** | ① Supabase 执行 [`init_memfire.sql`](./supabase/init_memfire.sql) 并建账号 → ② 配置 `.env.local` → ③ 运行 `npm run build` + `node scripts/deploy_netlify.mjs` | [从零部署上公网完整指南](./HANDOVER.md#五从零部署上公网完整操作指南) |
| **3. 防休眠与日常运维** | 配置 [`.github/workflows/keep-alive.yml`](./.github/workflows/keep-alive.yml) 每 3 天自动保活；改密码无需改代码 | [日常运维与数据灾备手册](./HANDOVER.md#六日常运维与数据灾备手册) |
| **4. 私有服务器 / Docker** | 直接运行 `npm run start:prod` 或使用根目录 [`Dockerfile`](./Dockerfile) 零改造私有化部署 | [系统架构与双模切换原理](./HANDOVER.md#二系统架构与运行原理) |

---

## 一、项目背景与架构演进经验

在复杂的定制化项目跟进场景中，传统横向多字段表格存在**“宏观无大盘、进度难下钻、多人协同难、离线无法用”**四大痛点。本项目通过三阶段持续重构，总结出一套可直接复用的轻量级管理系统落地实践：

### 1. 五层闭环产品架构
1. **底座与双模适配层（[src/api/client.js](src/api/client.js)）**：
   - 未配置云端环境变量时，自动对接本地零依赖 Node 服务（`server/index.mjs` + `server/storage.mjs`）；
   - 配置云端环境变量后，自动切换至 Supabase（Auth 真鉴权 + PostgreSQL RLS 行级安全 + 私有图床限时签名 URL），**前端页面代码零改动**。
2. **核心字典与业务强校验层（[src/constants/board.js](src/constants/board.js) / [src/utils/format.js](src/utils/format.js)）**：
   - 统一 5 阶段五色语义体系（已落地绿 / 待落地紫 / 推进中蓝 / 早期线索黄 / 已流失红）、支持**多部门协同归属**与业务分类字典；
   - **金额精度与隐私边界**：系统采购额在外部列表严格隐藏，仅在详情页内联直改并失焦自动补齐两位小数；
   - **完结态防呆拦截**：切换为「已落地」阶段时强制校验补填落地时间，保障大盘金额按时间区间统计 100% 准确。
3. **宏观决策大盘（Dashboard）**：
   - 顶部 5 列 KPI 卡片（点击直接带筛选穿透至列表）；
   - 中部 2:3 黄金对齐图表区：左侧全局阶段环形饼图 + 右侧部门双视图柱状图（「部门项目占有情况」堆叠柱图 / 「部门系统采购金额」带独立起止时间筛选）；
   - **部门专属下钻弹窗**：点击任意部门柱子弹出居中看板，展示该部门阶段横向分布、已落地（绿系）/ 未落地（蓝系）类型双环形图及各类型销售金额；
   - **底部双行动中心**：固定高度可滚动的「近期关键进展」（阶段优先级 + 最新编辑时间双级排序 + 橡皮擦物理擦除动效一键取消高亮）与「待办事项」（多项目关联 + 平滑删除线完成动效）。
4. **中观管理列表（List View）**：
   - 部门 / 阶段 / 类型 / 起止时间四维组合筛选 + 名称实时搜索 + 五色按阶段排序；
   - 行内高频微交互：免进详情直接切换类型下拉框、一键挂起/取消挂起、弹窗更新进展、批量多选删除；
   - **17 列工业级 CSV 引擎（[src/utils/csv.js](src/utils/csv.js)）**：支持按当前筛选结果一键导出（UTF-8 BOM 防 Excel 乱码），导入自动侦测 UTF-8 / GBK 双编码，并提供**「同名增量更新（保留原图与历史进展）」**与「全部新增」双模式。
5. **微观详情与时间轴（Detail View）**：
   - 采购额、起止时间、当前阶段、多选部门、业务类型全部支持所见即所得内联直改；进展历史时间轴支持新增带图进展、行内编辑、删除与切换大盘高亮。

---

## 二、关键工程优化实战（真实性能与安全跃迁）

| 优化维度 | 遇到的问题 | 落地解法 | 实测收益 |
| :--- | :--- | :--- | :--- |
| **图片与数据分离** | Base64 图片塞在单 JSON 中导致文件膨胀至 **30+ MB**，保存慢且超出浏览器 `localStorage` 上限 | 服务端抽离独立静态图床（本地 `/uploads` / 云端 Private Bucket），脚本无损迁移图片并替换为路径引用 | 核心 JSON 体积缩小 **460+ 倍**（降至几十 KB），加载与保存毫秒级响应 |
| **写入安全与防丢** | 整文件直接覆写无校验、无备份，传输中断存在写坏数据风险 | 写入前强校验 JSON 数组合法性 + 防空数组误清空 + `tmp -> rename` 原子落盘 + 自动滚动保留 20 份历史快照 | 彻底消除写坏/误清风险，随时可按历史快照恢复 |
| **多人并发冲突保护** | 多终端同时编辑导致“后写覆盖先写”；React 19 严格模式双触发 updater 引发假冲突 | HTTP `X-Data-Version` / 数据库 `version` 乐观锁 + 前端移出 `setState` 副作用并引入串行保存队列 | 杜绝自己撞自己的假 409，真实多人冲突时弹窗引导合并或刷新 |
| **零成本公网安全架构** | 摆脱个人主机 24 小时开机依赖，同时保障公网数据与图片不裸奔 | Netlify 托管前端 + Supabase Auth 真鉴权 + PostgreSQL RLS（匿名全拒）+ **Private 私有图床（登录后批量签发 1 小时限时签名 URL）** + GitHub Actions 3 天定时保活 | **¥0 成本** 24 小时公网在线，未登录状态无法读取任何业务数据或图片 |

---

## 三、技术栈与目录结构
- **前端**：React 19 + Vite 8 + Tailwind CSS v3 + Recharts 3 + Lucide-react + `@supabase/supabase-js`
- **后端 / 部署**：零依赖原生 Node `http` 生产服务（`server/index.mjs`）+ `Dockerfile` + `netlify.toml` + `supabase/init_memfire.sql`

```text
├── src/
│   ├── api/client.js          # 本地 / 云端双模数据适配层（含私有桶限时签名）
│   ├── constants/board.js     # 全局字典、色彩体系与虚构演示数据
│   ├── utils/format.js        # 部门归一化、日期与金额格式化
│   ├── utils/csv.js           # RFC-4180 17 列 CSV 导出与双编码增量导入引擎
│   └── App.jsx                # 五层闭环看板主应用
├── server/
│   ├── storage.mjs            # 原子落盘、滚动备份、乐观锁与本地图床引擎
│   └── index.mjs              # 独立 Node 生产服务
├── scripts/                   # 图片迁移、数据规范化、一键上云与 Netlify POSIX 发布脚本
├── supabase/init_memfire.sql  # 云端建表、RLS 安全策略与私有存储桶初始化 SQL
├── .github/workflows/         # 定时保活防休眠 Workflow
├── Dockerfile / netlify.toml  # 容器化与 Serverless 部署配置
└── .env.example               # 云端环境变量模板
```

---

## 四、本地快速体验
```bash
# 1. 安装依赖
npm install

# 2. 启动本地预览（默认端口 5173，演示密码：demo2026）
npm run dev

# 3. 构建并启动独立生产服务
npm run start:prod
```

> 如需切换至云端 Serverless 模式或查看完整的公网部署、安全加固与运维步骤，请直接阅读根目录 [**完整部署、运维与交接手册（HANDOVER.md）**](./HANDOVER.md)。
