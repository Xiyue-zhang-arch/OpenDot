# OpenDot

<p align="center">
  <img src="web/public/icons/logo-1024.png" alt="OpenDot application logo" width="96" />
</p>

<p align="center">
  <strong>可以直接对话、持续接受委托的个人 AI 助手与团队</strong><br />
  把工作交给你的 Dot，随时查看进展、处理授权，在自己的设备间继续。
</p>

<p align="center">
  <a href="https://github.com/Xiyue-zhang-arch/OpenDot">GitHub</a> ·
  <a href="DESIGN.md">设计规范</a> ·
  <a href="docs/API.md">API</a> ·
  <a href="docs/ACL-MATRIX.md">权限模型</a> ·
  <a href="SECURITY.md">安全策略</a>
</p>

## 产品定位

OpenDot 面向个人与团队，复用 Pi Agent Runtime、已有 Goal、群聊、工具授权和记忆边界。
Dot 是用户可命名的个人助手；默认协调员通过稳定身份识别，不会被界面强制改名为 Chief。
产品优先呈现对话、工作进展和需要处理的授权；Workspace、Runtime 与执行详情保留在高级入口。

- 对话入口读取已有授权会话，打开页面或重新连接不会自动提交任务。
- 群聊使用明确提及和受控委派，显示服务端任务、审批与结果。
- 工作页集中查看目标、进展和待处理事项。
- Web/PWA/Electron 共用业务前端；手机活动会话保留聊天与输入区，详情按需打开 Sheet。
- 本地文件、命令和设备仍受原有 Workspace、Host Policy、Capability 与审批约束。

底层执行与交付的验收边界见 [评估记录](docs/personal-agent/evaluation.md) 和
[云端验收](docs/personal-agent/cloudflare-real-acceptance.md)。界面图片不证明真实云端部署或模型能力。

## 界面与体验

[DESIGN.md](DESIGN.md) 是 Web、PWA 和 Electron 的设计规范。当前桌面工作台采用深灰应用导航、
白色消息列表和浅灰聊天区。私聊、群聊共用消息排版、输入区和操作菜单，支持浅色与深色主题。

<p align="center">
  <img src="docs/frontend-redesign/current/desktop-conversation.png" alt="当前 OpenDot 桌面工作台，包含应用导航、消息列表和聊天区，数据为模拟验收数据" width="1100" />
</p>

<p align="center">
  <img src="docs/frontend-redesign/current/desktop-group-dark.png" alt="当前 OpenDot 深色群聊界面，数据为模拟验收数据" width="1100" />
</p>

截图来自当前前端构建的浏览器验收，API 和 WebSocket 均被模拟，不包含真实用户资料或模型运行结果。
导航行为的验证见 [导航与工作区记录](docs/verification/sidebar-workspaces-2026-12-05.md)。

### 页面入口

| 入口             | 当前交互                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| 消息             | 顶部搜索 Dot 和对话，快捷头像切换 Dot；Dot 助手和群聊默认展开，标题右侧的加号分别新建 Dot 和群聊                    |
| 工作区与会话管理 | 默认折叠；内含默认折叠的工作区和最近会话。工作区标题右侧的加号用于新建；展开具体工作区后，点击绑定 Dot 进入已有会话 |
| 聊天             | 查看流式消息、执行进展和审批；文件与电脑通过独立标签或面板打开，私聊协作按服务端状态显示                            |
| 我的工作         | 查看目标、进展和成果；启用目标功能后提供例行任务与重要通知。未启用时进入定时任务页                                  |
| 需要你处理       | 集中查看当前账号有权处理的事项与审批                                                                                |
| 高级功能         | 进入能力库、Dot 配置、工作区记忆及用量等管理页面                                                                    |
| 能力库           | 在智能家居、Skills、MCP 和 Plugins 间切换；未配置连接时提供接入指引                                                 |
| 设置             | 配置模型、消息渠道、个人偏好和账号信息，具体可见项取决于权限                                                        |

展开工作区不会新建会话或提交任务。搜索时自动展开匹配内容；清空搜索后恢复原折叠状态。
手机端使用全宽聊天与抽屉式详情，不常驻桌面的两列导航。刷新或重新联网后，以服务端消息和运行快照恢复状态。

## 品牌与兼容性

项目和应用品牌为 OpenDot，沿用已选定的白色机器人应用标识。每个 Dot 的头像和名称独立于应用品牌，
已有个性化名称与历史名称不会自动覆写，可在 Dot 详情的设置中修改。

兼容标识继续保留：`MINICLAW_*` 环境变量、`miniclaw` 包/工具名称、现有数据库与 API、
Cookie/存储键、Docker 镜像标签和 Electron `cc.miniclaw.desktop`。桌面数据继续使用原有目录，
不因显示名称变化而创建空白用户配置。旧部署不需要因本次视觉修改进行数据迁移。
详细范围见 [品牌与仓库兼容说明](docs/opendot-brand-compatibility.md)。

## 核心功能

### Agent 与 Workspace

- 用 Agent Profile 保存身份、模型、思考级别、Skills、MCP 与执行策略。
- 提示词编辑器提供制造业产线异常分析模板，可基于已授权的只读数据源整理批次追溯与排产建议；它不连接 MES/ERP，也不会控制 PLC 或自动放行产品。
- 每个 Workspace 拥有独立的文件、Session、Memory、渠道绑定和执行边界。
- Home Workspace 与自定义 Agent 分层管理，支持创建、重命名、重建、清空和删除。
- 支持 Host 与 Docker 两种执行方式；需要隔离的任务可以在 Agent Runner 容器中运行。

### Pi Agent Runtime

- 基于 Pi Agent Runtime 提供 prompt、流式输出、工具调用、Session 持久化与恢复。
- 支持 abort、follow-up、原生 compaction 和持久化 JSONL Session。
- 复用 OpenDot 已有的 MCP capability handler，并映射为稳定的 `mcp__miniclaw__*` 工具。
- Subagents 通过 Pi extension 与显式的 spawn/stop 生命周期桥接。
- Runtime 不会静默假装拥有缺失能力；尚未接入 Pi 的 Web Search/Web Fetch 能力会保持明确不可用。

### Memory 与上下文

- Memory 按 Workspace 隔离，不在不同工作区之间隐式共享。
- 支持事实、偏好、决策和经验等知识类型，以及搜索、编辑、忘记和版本历史。
- 写入使用 revision 与 compare-and-set，避免并发编辑覆盖彼此的修改。
- 每条 Memory 可记录来源 Session、来源类型、观察时间和变更历史，便于回溯 provenance。
- Runtime 只注入当前 Workspace 允许使用的记忆，不把平台身份约束当作普通用户记忆。

### Skills、MCP 与 Plugins

- 内置、宿主机、项目、用户、Workspace 和 Plugin 层级的 Skills 统一解析。
- 能力库集中展示 Skills、MCP 与 Plugins 的可用状态、依赖和能力预览。
- Plugin Catalog 支持扫描、导入、版本快照和用户启用配置。
- Agent 运行前会计算有效能力 Manifest，并把 Skills、MCP、Memory、Workspace 与渠道上下文按策略注入。
- 路径穿越、符号链接逃逸、越权 Workspace 与未授权 capability 会在边界层拒绝。

### 智能家居

- Dot 通过统一 `home_*` 工具查询和控制已授权设备，不需要知道底层是米家、Home Assistant 还是其他 Provider。
- 支持工作区授权、设备能力校验、高风险审批、命令幂等、状态回读和操作审计。
- 米家通过内置通用 MIoT Provider 接入，用户只需在智能家居页面扫码；Home Assistant 可直接使用长期访问令牌接入。详见 [`docs/smart-home.md`](docs/smart-home.md)。

### 渠道与自动化

- 支持将消息渠道绑定到指定 Workspace 或 Session，并按用户、群聊、话题和 owner 规则进行 ACL 判断。
- 支持飞书、Telegram、QQ、钉钉、微信、Discord、WhatsApp 等消息入口。
- Scheduler 支持 Cron、固定间隔和一次性任务，提供立即运行、暂停、取消、运行历史和结果投递。
- 后台任务、Subagent 和渠道回复都沿用同一套 Workspace、Session、owner 与权限上下文。

### 协作、电脑与成果

- 私聊协作以独立子线程展示后台工作，各自保留会话、预算和授权范围。
- Computer/Home 页面与聊天面板展示电脑资源、任务状态和人工接管入口，具体执行需要设备在线及相应授权。
- 例行任务支持先预览、再确认；结构化成果与重要通知关联服务端记录，不能将模型口头声明视为执行回执。
- 微信私聊可将任务交给已授权的 Dot 群，详见下方的微信群协作说明。

### Electron Desktop

- Electron 只是 Desktop Shell，复用现有 Web Client，不在 Renderer 中承载数据库、文件系统、凭证、Docker 或 shell/process 权限。
- Main Process 负责窗口生命周期、外部链接、菜单和受限 IPC；Preload 只暴露白名单 API。
- 默认提供 macOS arm64 打包配置，并保留 Windows、Linux 目标配置。
- 同一套 Renderer 可以连接本地 Backend，也可以通过 `MINICLAW_SERVER_URL` 连接远程 OpenDot 服务。

## 工作原理

```text
Web Client / Electron Desktop / Message Channels
                         │ HTTP + WebSocket / Channel Adapters
                         ▼
                OpenDot Backend
        Auth · API · Queue · Scheduler · ACL
                         │
        ┌────────────────┼─────────────────┐
        ▼                ▼                 ▼
   Workspace         Capability         Channel
   Session           Registry            Binding
   Memory            Skills/MCP          Delivery
                         │
                         ▼
                 Pi Agent Runner
                   Host / Docker
                         │
                         ▼
                Pi Agent Runtime
          Tools · Extensions · Subagents
```

核心边界保持清晰：Backend 负责认证、持久化、队列、调度、渠道和授权；Pi Runner 负责 Agent 执行；Workspace 决定文件与运行边界；Electron Renderer 只负责界面和受限的桌面桥接。

## 代码组织与二次开发

| 模块           | 代码位置与职责                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 页面与导航     | [`web/src/pages`](web/src/pages)、[`web/src/components/layout`](web/src/components/layout)，负责页面组合、导航与工作区展示                                             |
| 聊天与群聊     | [`web/src/components/chat`](web/src/components/chat)、[`web/src/features/bot-groups`](web/src/features/bot-groups)，负责消息、输入、成员和审批交互                     |
| 前端状态       | [`web/src/stores`](web/src/stores)，通过 Zustand 管理接口结果与页面状态                                                                                                |
| 网络与错误     | [`web/src/api/client.ts`](web/src/api/client.ts) 处理认证 Cookie、超时和 HTTP 错误；[`web/src/utils/error.ts`](web/src/utils/error.ts) 统一提取错误信息                |
| 视觉样式       | [`web/src/styles`](web/src/styles)，统一应用壳、导航、消息与输入区样式；修改前先读设计规范                                                                             |
| HTTP 与权限    | [`src/routes`](src/routes)、[`src/web-context.ts`](src/web-context.ts)，组织路由、资源访问校验与业务操作                                                               |
| Runtime 与任务 | [`src/personal-agent`](src/personal-agent)、[`src/task-scheduler.ts`](src/task-scheduler.ts)、[`src/group-queue.ts`](src/group-queue.ts)，负责持久会话、任务调度与执行 |
| 群聊与渠道协作 | [`src/bot-groups`](src/bot-groups)、[`src/im-manager.ts`](src/im-manager.ts)，负责讨论、受控委派、账号路由与结果投递                                                   |
| 智能家居       | [`src/smart-home`](src/smart-home)、[`apps/smart-home-mcp`](apps/smart-home-mcp)，负责 Provider、设备授权和 MCP 接入                                                   |
| Agent Runner   | [`container/agent-runner/src`](container/agent-runner/src)，对接 Pi、工具和 Host/Container 执行环境                                                                    |
| 桌面封装       | [`electron/src`](electron/src)，负责 Main/Preload 与受限桌面能力                                                                                                       |
| 验证           | [`tests`](tests)、[`web/tests/e2e`](web/tests/e2e)，分别存放组件、业务与故障测试，以及浏览器交互测试                                                                   |

新增功能通常从页面、Store/API 和对应服务端路由开始，再接入现有 Runtime 或领域函数。
权限判断留在服务端。整理重复代码时保留请求去重、账号与工作区隔离、取消和重试规则；
仍有调用方的兼容运行器与协议不能仅凭名称陈旧就删除。

## 快速开始

### 环境要求

- Node.js 22.19 或更高版本（推荐 Node.js 24 LTS；Pi Durable 存储需要内置 SQLite）
- npm
- GNU Make 为可选工具，仅使用 `make` 命令时需要；下方 npm 启动流程不依赖它
- 如果使用容器执行模式，需要 Docker

### 启动 Backend 与 Web Client

```bash
git clone https://github.com/Xiyue-zhang-arch/OpenDot.git
cd OpenDot

npm install
npm --prefix web install
npm --prefix container/agent-runner install

# 首次安装或依赖更新后构建 Backend、Web 与 Agent Runner
npm run build:all

# 启动生产式本地服务
npm start
```

默认地址：<http://127.0.0.1:3000>

以上 npm 命令同样适用于 Windows PowerShell。先确认终端当前目录是包含 `package.json` 的 OpenDot 根目录。
`npm start` 使用已构建的文件，修改后端代码后需重新构建；开发时使用 `npm run dev:all`。

开发模式可以直接启动 Backend 和 Vite Web Client：

```bash
npm run dev:all
```

首次进入时完成管理员初始化和 Provider 配置即可。Provider/渠道接入步骤现在可以选择“稍后设置”，跳过后仍可进入工作台，之后在设置中补齐模型和渠道配置。
使用真实对话需要配置有效模型凭证；仅启动页面不会自动获得模型、消息渠道或设备权限。

默认启动只提供本机服务。让其他人访问时需要持续运行后端，并配置 HTTPS 入口。
单独部署 `web/dist` 无法提供 Agent 执行、数据库和渠道连接。云端 Runtime 的部署边界见
[部署文档](docs/personal-agent/cloudflare-deployment.md)。

Agent 容器镜像默认使用 `helsome/miniclaw-agent:latest`，可以通过 `MINICLAW_CONTAINER_IMAGE` 或 `CONTAINER_IMAGE` 覆盖。

容器模式要求 Docker 可用且镜像已安装。`make start` / `make dev` 优先使用本地已有镜像；缺失时拉取远程镜像。若出现 `pull access denied`，先确认镜像确实已发布、当前账号有读取权限，或配置可访问的镜像地址。管理员也可以在仓库根目录执行 `docker build --pull -t helsome/miniclaw-agent:latest container` 从当前源码构建。服务启动与镜像构建必须连接同一个 Docker daemon；使用独立 Docker 环境时，给服务和构建命令设置相同的 `DOCKER_HOST`。需要使用本机已有 HTTP(S) 代理时，可通过 `MINICLAW_CONTAINER_PROXY` 指定容器能访问的代理地址；容器里的 `127.0.0.1` 指向容器本身。该默认值只作用于 Container Runner，显式的 Provider / 工作区代理配置优先。

第三方 OpenAI Completions 接口需在 Provider 的自定义环境变量中设置 `MINICLAW_MODEL_API=openai-completions`；默认协议为 `anthropic-messages`。该设置同时用于普通 Dot 对话的 Host / Container Runner。生产容器使用镜像内配套的源码和 Prompt；仅开发时可显式设置 `MINICLAW_CONTAINER_LIVE_SOURCE=true` 挂载本机源码，修改正式 Runner 后应重新构建镜像。

原生群聊可在项目根目录的 `.env` 中启用，本机多 Dot 讨论需要以下配置，保存后重启后端：

```dotenv
MINICLAW_BOT_GROUPS=true
MINICLAW_BOT_HANDOFFS=true
MINICLAW_DURABLE_RUNTIME=true
```

点击消息列表中群聊标题右侧的加号即可新建群聊，也可从 Dot 和对话面板进入。选择已有 Dot 创建群聊后，点击「允许 Dot 相互回应」，再发送消息开始讨论。普通文本讨论沿用各 Dot 已配置的模型，由群聊所有者的操作准备有用量上限的对话授权；文件、设备和其他工具能力仍需单独授权。页面会显示可用 Dot 数、讨论是否开启，以及配置失败后的重试入口。

群聊消息与各 Dot 的持久会话会保留，重启后可继续查看和使用。`MINICLAW_DURABLE_MAIN` 是独立的主会话迁移开关，启用原生群聊无需设置它。

### 启动 Electron Desktop

先启动 Backend 与 Vite：

```bash
npm run dev:all
```

再在另一个终端启动桌面端：

```bash
MINICLAW_RENDERER_URL=http://127.0.0.1:5173 npm run desktop:dev
```

Windows PowerShell 使用以下写法：

```powershell
$env:MINICLAW_RENDERER_URL = 'http://127.0.0.1:5173'
npm run desktop:dev
```

如果直接使用 Backend 提供的构建后页面，可以省略 `MINICLAW_RENDERER_URL`：

```bash
npm run desktop:dev
```

连接远程 Backend 时：

```bash
MINICLAW_SERVER_URL=https://your-miniclaw.example.com npm run desktop:dev
```

打包命令：

```bash
# 生成未安装目录，适合本地冒烟验证
npm run desktop:package:dir

# 生成当前平台的安装包
npm run desktop:package
```

打包配置位于 [`electron/electron-builder.yml`](electron/electron-builder.yml)，图标资源位于 [`electron/assets`](electron/assets)。正式发布前请为目标平台配置签名与公证。

## 常用命令

| 命令                          | 说明                                                 |
| ----------------------------- | ---------------------------------------------------- |
| `npm run dev:all`             | 启动 Backend、Vite Web Client 与智能家居 MCP 服务    |
| `npm run build:all`           | 构建 Backend、Web Client 与 Agent Runner             |
| `npm run typecheck`           | 检查 Backend TypeScript                              |
| `make typecheck`              | 执行 Backend、Web、Agent Runner 的完整类型与文档检查 |
| `npm test -- --run`           | 运行 Vitest 测试                                     |
| `npm run desktop:typecheck`   | 检查 Electron Main/Preload 类型                      |
| `npm run desktop:build`       | 构建 Electron Main/Preload bundle                    |
| `npm run desktop:package:dir` | 构建并生成目录形式的桌面应用                         |
| `npm run desktop:package`     | 构建并打包桌面应用                                   |
| `make backup`                 | 创建运行时数据备份                                   |
| `make restore FILE=...`       | 恢复指定备份                                         |
| `make status`                 | 查看 Backend、日志和 Docker 状态                     |
| `make stop`                   | 停止当前端口上的 OpenDot 服务                        |

## 配置入口

| 环境变量                   | 用途                                                | 默认值                          |
| -------------------------- | --------------------------------------------------- | ------------------------------- |
| `MINICLAW_SERVER_URL`      | Electron 要连接的 Backend 地址                      | `http://127.0.0.1:3000`         |
| `MINICLAW_RENDERER_URL`    | Electron 要加载的 Renderer 地址，适合本地 Vite 开发 | 与 Server URL 相同              |
| `MINICLAW_CONTAINER_IMAGE` | Agent Runner 使用的容器镜像                         | `helsome/miniclaw-agent:latest` |
| `CONTAINER_IMAGE`          | 容器镜像的兼容覆盖项                                | 同上                            |
| `WEB_PORT`                 | Backend 监听端口                                    | `3000`                          |
| `MINICLAW_DEMO_OPEN`       | 回环地址免登录演示模式，详见 [`DEMO.md`](DEMO.md)   | 关闭                            |
| `PROVIDER_SETUP_SKIPPED`   | 没有系统设置文件时跳过 Provider 引导                | 关闭                            |

不要把 API Key、Session Cookie 或其他凭证写入命令行历史、截图或提交到仓库。远程部署时使用 HTTPS/WSS，并为反向代理、Cookie 和访问控制配置独立的安全边界。

## 执行与安全边界

- Backend 由 Node.js 运行，负责认证、API、WebSocket、队列、调度、渠道连接、Provider、用量和 SQLite 持久化。
- Docker 只隔离 Agent 执行环境，不承载 Desktop UI，也不替代 Backend 的授权层。
- Electron BrowserWindow 使用 `contextIsolation`、关闭 `nodeIntegration` 和 sandbox。
- Renderer 不直接读取文件、数据库或凭据；需要本机能力时只通过受限 Preload IPC 调用。
- 外部链接由 Main Process 校验协议后打开；Renderer 导航限制在允许的 Backend/Renderer origin 内。
- Workspace ACL、owner、用户角色、系统权限和 Host 执行策略在服务端共同判定，不能因为拥有某一层权限就自动越过其他边界。
- Memory、Skills、MCP、Plugins 和 Scheduler 任务都继承用户、Agent、Workspace 与 Session 上下文。

更多权限约束见 [`docs/ACL-MATRIX.md`](docs/ACL-MATRIX.md)，安全问题请参考 [`SECURITY.md`](SECURITY.md)。

## 项目状态

OpenDot 当前处于持续开发阶段。仓库已经包含：

- Pi Agent Runtime 生产执行路径与 runtime-neutral contract。
- Web Client 与 Electron Desktop Shell。
- Agent Profile、Workspace、Session、Memory、Skills、MCP、Plugins 和 Subagents。
- 多用户认证、ACL、owner 生命周期、调度任务、用量和渠道接入。
- Host/Docker 双执行边界，以及 macOS arm64 的 Electron 打包配置。

真实模型调用、Docker 执行、渠道连接和远程部署仍然依赖本地凭证、服务配置与运行环境；没有外部 Provider 时，可以先启动 UI、完成本地初始化，并在设置中稍后补齐配置。

## 路线图

### 近期

- 补充 Pi Runtime 的 Web Search/Web Fetch 等能力适配。
- 完善渠道 onboarding、运行监控和失败恢复提示。
- 增加更多 Electron 打包、签名和发布验证路径。
- 持续收敛 Workspace、Memory、Skills 与 Scheduler 的产品文档。

### 长期

- 更完整的跨平台桌面构建。
- 更丰富的 Agent/Plugin/Provider 扩展模型。
- 可视化的运行轨迹、证据链与成本分析。
- 面向贡献者的能力注册、Skill 开发和渠道适配指南。

## 文档

- [`docs/API.md`](docs/API.md) — HTTP API、认证和主要资源接口
- [`docs/ACL-MATRIX.md`](docs/ACL-MATRIX.md) — 用户、Workspace、Channel、Host 与任务权限矩阵
- [`docs/workspace-memory-v2.md`](docs/workspace-memory-v2.md) — Workspace Memory 的数据模型、版本与交互边界
- [`docs/runtime-migration.md`](docs/runtime-migration.md) — 从旧运行时到 Pi Agent Runtime 的迁移记录
- [`docs/personal-agent/architecture.md`](docs/personal-agent/architecture.md) — Personal Agent 架构现状与迁移边界
- [`docs/personal-agent/goals-and-tasks.md`](docs/personal-agent/goals-and-tasks.md) — 可选 Goal 任务入口、现有 Scheduler 集成与运行预算（`MINICLAW_PERSONAL_GOALS=true`）
- [`docs/personal-agent/evaluation.md`](docs/personal-agent/evaluation.md) — 可复现的验证证据与未验证事项
- [`docs/PROMPT-SKILL-RUNTIME-TEST-PLAN.md`](docs/PROMPT-SKILL-RUNTIME-TEST-PLAN.md) — Prompt、Skill、Runtime 与 Agent Builder 验证计划
- [`docs/miniclaw-migration-cleanup.md`](docs/miniclaw-migration-cleanup.md) — 品牌和运行时命名迁移记录
- [`SECURITY.md`](SECURITY.md) — 安全问题报告与处理策略

## 参与贡献

欢迎提交 Issue 与 Pull Request。提交前建议运行：

```bash
make typecheck
npm test -- --run
npm run build:all
npm run desktop:typecheck
npm run desktop:build
```

如果改动了 UI、桌面窗口或交互流程，请附上截图或简短的视觉 QA 说明。新增桌面能力优先放在 Main/Preload，并保持 Renderer 不接触 SQLite、filesystem、credentials、Docker 和 shell/process。

## 通过微信安排群协作任务

已配对的微信私聊可以连接一个自己拥有的原生 Dot 群。群里必须启用相互讨论，并包含微信当前绑定的 Dot。在微信发送 `/team 群名` 完成连接，之后直接发送任务。系统会复述原始需求，把任务提交到该群，并把公开结果回复到原微信账号。

- `/team status` 查询最近任务的进度或结果。
- `/team stop` 停止最近仍在运行的任务。
- `/team off` 关闭群协作，恢复当前 Dot 的普通私聊。
- 收到成果审批通知后，复制其中完整的 `/approve 审批ID 摘要` 或 `/deny 审批ID 摘要` 命令。普通的“同意”不会授予工具权限。

文件权限仍由每位 Dot 的群授权决定。Node 本地任务可显式授予 `read_workspace_file` 和 `create_approved_artifact`。前者支持受工作目录约束的目录列表、UTF-8 文本和有文字层的 PDF；PDF 需要安装 `pdftotext`，也可用 `MINICLAW_PDFTOTEXT_PATH` 指定其绝对路径。扫描 PDF 尚需 OCR。审批完成的成果新建到对应 Host 工作目录的 `OpenDot成果/审批ID.md`，不覆盖原文件。

原生群会话的工具身份不可变。已有纯对话会话需要增加文件能力时，应新建专门的任务群，在首次执行前完成授权。工具授权到期后需重新检查授权。微信请求、原生讨论和出站消息分别保留原始身份；发送回执不明时不会自动重复发送，可通过新的 `/team status` 主动查询结果。回复凭据按微信账号加密保存，用于服务重启后回传任务结果。

任务已经结束但结果尚未通知时，`/team status` 与自动通知共用同一条完成结果，不补发过期的任务确认。同一条查询重试或服务重启后重放不会再发送一份结果。收到通知后主动发送新的查询仍可查看结果。最终通知优先采用协调员的最后结论，并附上已保存成果的位置，不拼接过时的审批进度和全部群发言。

## License

OpenDot 使用 MIT License，详见 [`LICENSE`](LICENSE)。
