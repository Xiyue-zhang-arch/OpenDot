# OpenDot Design System

> OpenDot 的前端产品与视觉真相源。  
> 新增或修改 Web、PWA、Electron UI 前，必须先阅读本文档。

OpenDot 是 **Personal AI Assistant / Personal AI Team**，不是 Agent 管理后台。

设计目标：

> 用户打开 OpenDot 后，第一感受应该是“这是我的 AI 助手，我现在就可以和它说话”，而不是“这是一个需要配置的 Agent Dashboard”。

桌面工作台参考飞书的应用导航、会话列表和聊天区结构，保持 conversation-first 交互。
视觉以用户提供的飞书消息截图为主，保留 OpenDot 品牌和 Dot 身份。

---

## 1. Design DNA

当前聊天界面参考用户提供的飞书桌面截图，以及 https://www.feishu.cn/product/messenger 的公开页面。
此前 OpenDot 公开演示仍作为已有交互的补充参考。桌面采用深灰应用导航、白色会话列表、浅灰消息区。
常规桌面应用栏 176px，会话列 304px。较窄桌面使用 64px 应用栏和 260px 会话列，手机保持全宽聊天。
输入区采用 1000px 内容上限、白底细边框和 10px 圆角。桌面发送按钮为 34px 蓝色圆形，
手机上的发送、附件和提及操作保留至少 44px 触点。私聊、群聊和首页输入区共用 `composer.css`，
保留原有草稿、输入法、快捷键、附件、停止和审批行为。聊天正文和作者行由 `conversation.css` 统一。
桌面应用壳统一使用 36px 公共状态栏，连接状态由 WebSocket 与网络状态提供，
用量、跨设备和主题入口全站一致。私聊与群聊采用两行会话标题区，Dot 配置模型与工作区用轻量标签区分。
配置模型不能作为历史回复实际使用模型的证明。私聊的记忆入口按当前工作区定位，
文件与电脑信息收进可关闭的侧面板。群聊的待确认数量只来自已核对且当前用户有权查看的审批快照，
不同工作区或会话分别计数，同一审批重复出现在快照中时只计一次。未确认的审批不能显示为已完成。
手机不增加常驻状态栏，保留完整聊天面积和至少 44px 的操作触点。
会话列表只显示真实消息时间，缺失时间不补造。快捷 Dot 跟随当前会话高亮。
导航分区均显示展开箭头。Dot 助手与群聊默认展开，工作区与会话管理默认折叠。
管理区内的工作区与最近会话分区默认折叠。工作区按真实名称组织，展开具体工作区显示其绑定 Dot。
新建入口统一放在 Dot 助手、群聊和工作区标题行右侧，不在消息标题或列表内重复显示新建工作区行。
点击工作区标题只展开内容，点击绑定 Dot 才进入该工作区既有会话。搜索时展开匹配内容。
搜索需区分加载、失败和空结果，清除关键词后将焦点还给搜索框。
消息操作浮层共用灰白蓝样式，支持方向键、Home、End、Escape 与 Tab，手机触点至少 44px。
文件列表需区分读取失败与空目录。错误、加载和回执按账号、工作区、目录和请求范围定位，
晚到结果不能覆盖新请求或其他账号的列表。保留旧数据时必须标明未更新，并提供重试。
Dot 使用浅色几何轮廓、同色描边和双眼，小头像为 26px。上传图片和显式 emoji 的优先级保持不变，
同一 Dot 在侧栏、会话标题、消息和成员列表沿用同一份 Profile 身份。状态只反映实际运行数据。
公开演示中的账号、生产数据、模型用量和审批结果不能复制成真实产品数据。手机继续使用完整聊天布局。

公共展示页的视觉参考包括飞书开放平台首页（https://open.feishu.cn/?lang=zh-CN）。
采用它清晰的标题层级、浅蓝首屏、蓝色主操作与功能分区节奏，保留 OpenDot 品牌。
登录后的产品继续遵守本文的 Conversation First 结构。

展示页样式集中在 `web/src/styles/landing.css`。公共页使用局部浅蓝背景
`--landing-tint` 和产品预览背景 `--landing-preview-bg`，同时提供深色值。
工作台应用栏采用深灰色，会话列表采用白色，列表选中态使用浅蓝色。
深灰应用栏的选中项使用更亮的底色和白色文字，不与会话列表选中态混用。
交互预览必须标明示例，不得将模拟结果、未经验证的指标或外部系统接入作为已完成能力展示。

能力库与智能家居页参考用户提供的产品截图，采用实心品牌蓝分类选中态、
1440px 内容宽度、桌面 36px 和手机 20px 边距。分类导航进入正常文档流，
与 AppLayout 共用一个纵向滚动容器，不能遮挡页面标题。智能家居以连接卡片、
设备卡片和操作记录展示真实数据；未连接时显示接入选择，不填充已连接设备或场景。
工作区授权放在可展开的次要区域，技术状态与原始数据按需展开。
相关样式分属 `capabilities.css`、`smart-home.css`、`sidebar-polish.css`，
保持浅色与深色 token 一致。美化不自动创建连接、授予控制权限或执行设备操作。

全站应用界面使用 `--font-interface`，由 `interface.css` 随应用壳统一加载。
侧栏链接与操作按钮共用 `SidebarNavigationItem` 的展示约定，以 `aria-current="page"`
表示当前入口。同一导航区域的选中项统一使用各自的选中颜色和 600 字重，常态为 400 字重；
行高至少 44px，字号 14px，图标 18px。不得再为某个入口添加单独的选中字体或背景。
任务、待处理、目标和设置等页面共用标题层级，公共页面标题桌面为 28px、手机为 24px。
界面字体统一不覆盖 AI 正文的衬线阅读样式和代码的等宽字体。

OpenDot 的设计关键词：

- clean
- airy
- conversational
- personal
- playful
- restrained
- blue
- rounded
- native
- low-chrome

避免：

- dashboard-first
- card soup
- glass everywhere
- gradients everywhere
- neon
- heavy shadow
- engineering-console
- runtime-first UI

统一公式：

```text
Grok Bot
= Information Architecture

MiniMax-inspired Design System
= Color / Type / Radius / Spacing / Motion

OpenDot
= Brand Identity

OpenDot Runtime
= Hidden Infrastructure
```

---

## 2. Product Model: Dot First

用户理解的一级对象是 **Dot**。

```text
Dot
├── display name
├── avatar
├── personality / Agent Profile
├── model
├── memory
├── capabilities
├── conversations
└── goals / ongoing work
```

底层可以继续映射到：

- Agent Profile
- Workspace
- Product Session
- Pi Durable Conversation
- Goal
- Handoff

但普通用户不应该被迫理解这些底层对象。

### 2.1 Chief 不是用户名称

`Chief` 只允许作为内部 coordinator role / system role。

禁止在 UI 中硬编码：

```ts
profile.is_default ? 'Chief' : profile.name;
```

用户可见名称必须使用 Dot 自己的 `display_name`。

默认 Dot 也必须可以重命名，例如：

- Mini
- 研究助手
- 代码搭子
- 投资研究
- 内容创作

系统判断默认协调员使用稳定字段，例如：

- `is_default`
- role
- profile id

不要依赖字符串 `"Chief"`。

---

## 3. Information Architecture

### 3.1 Desktop

核心布局：

```text
Application navigation | Conversation list | Current conversation
Messages                | Dot shortcuts     | Identity and resource tabs
Work                    | Dots              | Message timeline
Memory                  | Group chats       | Optional context panel
Capabilities            | Recent sessions   | Anchored composer
Settings                | Workspace tools   | Safe area
```

桌面消息页面保留三个主要区域：

1. 深灰应用导航
2. 白色 Dot 与会话列表
3. 浅灰聊天区

Context、Approval、Goal Detail、Tool Trace 按需打开，不常驻占据聊天区域。
工作、记忆和设置等非消息页面只保留应用导航与当前页面，不显示会话列表。

### 3.2 Mobile

核心页面是完整聊天：

```text
Header
────────────────
Message timeline
...
...
────────────────
Composer
safe-area
```

活动会话中：

- 不显示常驻 Bottom Navigation 抢占 Composer 空间。
- 不把桌面 Sidebar 缩成窄栏。
- Secondary information 使用 Bottom Sheet。
- 用户应该能单手完成 Send / Approve / Deny / Mention。

---

## 4. Conversation First

OpenDot 的默认入口必须是一个真实 Conversation，而不是 Dashboard。

打开默认 Dot：

- 读取已有授权 Conversation。
- 不因打开页面创建新 Session。
- 不因 reconnect 自动提交输入。
- 空会话可以显示轻量 greeting。
- Composer 始终位于底部。

禁止把默认首页设计为：

```text
Composer
Running
Attention
Goals
Groups
Bots
Recent
```

这种纵向 Dashboard。

这些信息应该进入：

- left rail
- one-line inline status
- context panel
- sheet
- Work page
- attention badge

---

## 5. Composer Contract

Composer 是最重要的交互组件。

### Desktop

- 固定/docked 在 Conversation viewport 底部。
- 底部视觉间距：8–16px。
- 最大宽度建议 720–800px。
- Timeline 独立滚动。
- Timeline 的 bottom padding 必须至少等于 Composer 实际高度。
- Composer 高度变化不能推动整个页面重新布局。

### Mobile

- 对齐 `env(safe-area-inset-bottom)`。
- 键盘弹起时 Composer 仍然可见。
- 使用 visual viewport / keyboard observer 处理键盘，不要让整个聊天区域跳动。
- textarea 自动增高，但设置上限。
- `+`、`@`、Send 保持在自然拇指区域。
- 主要触控目标至少 44px。

### Mention

`@` 打开统一 Dot picker。

Desktop 使用轻量 popover。

Mobile 使用 Composer 上方 picker 或 Bottom Sheet。

用户输入的普通 `@name` 文本不能自动获得执行权限；mention metadata 继续使用现有受控逻辑。

---

## 6. Visual Tokens

以下是 OpenDot 的目标 token。新 UI 不应创建新的 ad-hoc 色值。

现有代码可以渐进迁移，但任何新组件必须优先使用语义 token。

### 6.1 Light

```css
--bg: #ffffff;
--surface: #fafafa;
--surface-2: #f0f0f0;

--fg: #222222;
--fg-strong: #18181b;
--muted: #45515e;
--meta: #8e8e93;

--border: #e5e7eb;
--border-soft: #f2f3f5;

--accent: #1456f0;
--accent-hover: #2563eb;
--accent-active: #1d4ed8;
--accent-on: #ffffff;

--success: #16a34a;
--warning: #eab308;
--danger: #dc2626;
```

### 6.2 Dark

Dark Mode 使用相同语义，不重新发明视觉风格：

```css
--bg: #111318;
--surface: #171a20;
--surface-2: #20242b;

--fg: #f3f5f7;
--fg-strong: #ffffff;
--muted: #a8b0bd;
--meta: #7f8998;

--border: #303641;
--border-soft: #252a32;

--accent: #8fb1ff;
--accent-hover: #abc3ff;
--accent-active: #c3d3ff;
```

Dark Mode 不使用高饱和 neon glow。

### 6.3 Color Rule

蓝色只负责：

- current Dot
- primary action
- send
- active navigation
- focus
- selected state
- working emphasis

普通内容主要使用黑 / 白 / 灰。

不要为每个功能分配一个品牌色。

---

## 7. Typography

建议统一：

```text
Display    Outfit
UI / Body  DM Sans
Code       SF Mono / JetBrains Mono / system monospace
```

中文使用系统高质量中文 sans fallback。

### Scale

```text
12px  metadata
14px  compact UI / navigation
16px  body / conversation
20px  small heading
24px  page heading
32px  major product heading
```

规则：

- 默认 `font-weight: 400/500`。
- 不要 everywhere `font-bold`。
- Display heading 才使用更明显的视觉重量。
- Conversation 正文优先可读性，不追求极高信息密度。

---

## 8. Spacing

基础单位：

```text
4
8
12
16
20
24
32
48
```

组件不得随意发明：

- 18px
- 22px
- 27px
- 34px

等一次性 spacing。

### Page Density

Conversation 页面比 Settings 更松。

Sidebar 比 Conversation 更密。

Approval / Sheet 保持清晰而不是尽量塞满。

---

## 9. Radius

只使用四档：

```text
8px     button / input / row hover
13px    composer / popover / compact surface
20px    sheet / modal / important surface
9999px  avatar / pill / status chip
```

禁止页面各自决定 `rounded-md/lg/xl/2xl`。

---

## 10. Elevation

默认是 flat。

```css
--elev-flat: none;
--elev-ring: 0 0 0 1px var(--border);
--elev-raised: 0 4px 6px rgb(0 0 0 / 0.08);
```

Shadow 只用于：

- popover
- sheet
- floating composer when necessary
- modal

不要在普通 Card、Bot Row、Goal Row 上使用明显阴影。

---

## 11. Motion

统一：

```css
--motion-fast: 150ms;
--motion-base: 200ms;
--ease-standard: cubic-bezier(0.2, 0, 0, 1);
```

允许：

- hover
- selected state
- sheet
- popover
- context
- composer resize
- task-state transition

禁止：

- decorative bouncing
- full-page zoom
- infinite glowing border
- large spring animation

支持：

`prefers-reduced-motion`

---

## 12. Component Grammar

所有页面必须复用同一套视觉语法。

### 12.1 Dot / Conversation Row

```text
[Avatar]  Researcher
          Researching Cloudflare...

                                Working
```

相同 grammar 用于：

- Dot
- Conversation
- Group
- Goal participant

默认 flat row。

### 12.2 Message

聊天消息：

- 无大 Card 外壳。
- 用户和 Dot 名称小而清晰。
- 文本是视觉主体。
- timestamp / metadata 弱化。
- 连续 system event 自动收敛。

### 12.3 Task Status

```text
● Researcher · Working
○ Developer · Waiting for your Mac
✓ Report completed
```

状态是一行信息，不是一整张 Dashboard Card。

点击后才显示详情。

### 12.4 Approval

Approval 是少数允许显式 Surface 的对象：

```text
Developer needs access

README.md
MacBook Pro

Reason
Inspect the current implementation.

This permission applies only to this task.

Deny                       Allow once
```

### 12.5 Sheet

统一：

```text
Title
short description

content

primary / destructive action
```

不要每个页面自己设计 Modal。

---

## 13. Card Policy

默认不用 Card。

### Flat

以下默认 flat：

- message
- Dot row
- conversation row
- group row
- goal row
- work row
- settings section

### Card / Surface

以下才允许明显 surface：

- Approval
- Attention requiring action
- artifact preview
- modal
- sheet
- critical empty state
- elevated composer

目标：

> 如果一个页面出现五张以上明显 Card，先重新检查信息架构。

---

## 14. Sidebar / Rail

Desktop 只保留一个主 rail。

推荐顺序：

```text
Search          +

Dots
Mini
Researcher
Developer

Groups
Product Team
Research Team

Recent
...

────────────

Work          2
Settings
Profile
```

禁止同时展示：

- product nav rail
- workspace sidebar
- agent panel

三套一级导航。

Workspace 是实现细节，除高级配置外不要进入一级 IA。

### 14.1 Navigation continuity

- `+` 打开创建面板后，始终并列显示「新建 Dot」和「新建群聊」；切换类型保留各自草稿。
- 「Dot 和对话」查找已有 Dot、群聊与历史对话，不作为发现群聊创建入口的必经步骤。
- 「设置」打开设置目录；设置详情页明确提供「返回设置」，深链接和刷新后也能回到目录。
- 手机端设置详情使用一条带返回入口的上下文标题栏，不再叠加 Dot 一级导航栏。
- 操作反馈与重试入口留在当前弹层内；未确认的提交保留原标识，明确拒绝的提交允许修正。

---

## 15. Work / Goal

Work 是 secondary surface，不是首页 Dashboard。

```text
My Work

Running
Needs attention
Scheduled
Completed
```

Goal detail 可以展示：

- objective
- team
- progress
- evidence
- activity

不要优先展示：

- Runtime ID
- Handoff ID
- checkpoint
- lease
- receipt digest

这些放进 Advanced details。

---

## 16. Dot Avatar

应用 Logo 与 Dot Avatar 是两个层级。

### App Icon

静态品牌符号：

- OpenDot 机器人脸
- 深色圆角底
- 白色 shell
- 蓝色眼睛
- 克制

### Dot Avatar

每个 Dot 拥有长期稳定的个体身份。

优先级：

1. user uploaded image
2. explicit emoji
3. deterministic generated avatar

动画必须由真实 server-authoritative state 映射：

- idle
- working
- thinking
- waiting
- attention
- completed
- error

动画不能创造执行状态。

---

## 17. Mobile Rules

Mobile 是独立布局，不是 Desktop 缩小版。

### Active Conversation

只保留：

- compact header
- timeline
- composer

不显示：

- permanent bottom nav
- dashboard sections
- desktop context rail

### Secondary Actions

使用 Bottom Sheet：

- task detail
- approval
- device permission
- Dot detail
- Goal progress
- artifact
- advanced settings

### Safe Area

必须考虑：

- `safe-area-inset-top`
- `safe-area-inset-bottom`
- keyboard
- PWA standalone

---

## 18. Loading / Empty / Error

### Loading

优先：

- skeleton
- subtle inline status

不要全屏 spinner。

### Empty

必须说明：

1. 当前是什么
2. 为什么为空
3. 下一步是什么

### Error

区分：

- network
- permission
- device offline
- approval required
- runtime unavailable
- uncertain result

不要统一显示：

`Something went wrong`

---

## 19. Accessibility

必须满足：

- keyboard navigation
- visible focus
- 44px touch target
- semantic labels
- listbox / mention keyboard support
- sheet/dialog focus trap
- return focus
- reduced motion
- sufficient contrast
- no color-only status

Hover 不能是发现操作的唯一方式。

---

## 20. Forbidden Patterns

新增 UI 时禁止：

### Product

- 默认 Dot 名称硬编码为 Chief
- 打开首页先看到 Dashboard 再进入聊天
- 一级导航暴露 Runtime/JID/Harness/DO
- Workspace 成为普通用户一级产品对象

### Layout

- active chat 同时出现 BottomNav 和 Composer
- Composer 跟随页面滚动
- 三层以上常驻 sidebar
- message timeline 与页面整体一起滚动

### Visual

- 大量 rounded-2xl Card
- 多重玻璃拟态
- 大面积 gradient
- neon glow
- 每个状态一个高饱和色
- 普通 row 使用 shadow
- 页面自行硬编码品牌色

---

## 21. Review Checklist

所有前端 PR 必须回答：

### Product

- 用户是否能立即判断下一步做什么？
- 这是聊天产品还是 Dashboard？
- 有没有暴露本可隐藏的基础设施？

### Conversation

- Composer 是否永远在正确的底部位置？
- Timeline 是否独立滚动？
- 最后一条消息是否会被 Composer 遮挡？

### Mobile

- 390×844 是否可单手使用？
- 键盘打开后 Composer 是否可见？
- 是否出现双重底栏？
- Safe area 是否正确？

### Visual

- 是否复用了 token？
- 是否出现新的 ad-hoc radius / spacing / color？
- 能否删掉一个 Card / Border / Badge 而不损失信息？

### Semantics

- 状态是否来自 server authority？
- UI 是否偷偷推导权限？
- reconnect 是否可能重复提交？

---

## 22. Required Visual Evidence

涉及核心页面的 PR 至少提供：

### Desktop

- 1440×900
- light
- dark

### Mobile

- 390×844
- light
- dark
- active conversation
- keyboard/composer
- bottom sheet

截图只能证明视觉。

权限、恢复、提交幂等等仍需真实 E2E。

---

## 23. Geometry Acceptance

Conversation PR 必须自动验证：

### Desktop

- Composer bottom edge 距 conversation viewport 底部 ≤ 16px。
- Timeline bottom padding ≥ Composer 实际高度。
- 页面只存在一个 primary rail。
- Context 打开不导致 Composer 跳离底部。

### Mobile

- Composer 在 safe area 上方。
- active conversation 不显示 permanent bottom nav。
- 模拟键盘后 Composer 仍可见。
- 最后一条消息不会被输入框覆盖。
- Mention picker 在 Composer 上方打开。

---

## 24. Implementation Source of Truth

设计规范：

`DESIGN.md`

实际 token：

`web/src/styles/product.css`

组件：

`web/src/components/`

页面：

`web/src/pages/`

如果代码与本文档冲突：

- 新代码必须按本文档实现。
- 旧代码按后续 PR 渐进迁移。
- 不得为了兼容旧视觉继续扩散新的不一致。

---

## 25. References

视觉 token 与统一设计系统方法参考：

- MiniMax Design System / OpenDesign  
  https://open-design.ai/plugins/design-system-minimax/

产品信息架构参考：

- Grok Bot 的 conversation-first 交互模式
- OpenDot 用户提供的实际 Grok Bot 桌面端参考截图

这些是设计参考，不要求像素级复制任何第三方品牌。

---

## Final Rule

如果某个页面第一眼仍然像：

> AI Admin Dashboard

它就还没有完成。

OpenDot 应该第一眼像：

> **一个可以立即开始对话、长期陪伴、能持续完成工作的 Personal AI Assistant。**
