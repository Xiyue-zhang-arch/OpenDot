import { useState } from 'react';
import {
  ArrowUp,
  Check,
  CheckCheck,
  Code2,
  FileText,
  FolderOpen,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { appIconUrl } from '../../utils/brand';

const scenarios = [
  {
    icon: FileText,
    title: '阅读与写作',
    description: '整理资料、提炼重点，让下一步更清楚。',
    prompt: '帮我整理这份调研笔记，提炼重点和待确认的问题。',
    file: '调研笔记.md',
    reply: '已将笔记整理为三个部分，方便你继续完善。',
    items: ['研究背景与核心问题', '现有资料与主要发现', '待确认的假设与下一步'],
  },
  {
    icon: Code2,
    title: '开发与排查',
    description: '结合项目文件，理解代码、定位问题。',
    prompt: '看一下这个项目的报错，帮我找出可能的原因。',
    file: 'server.log',
    reply: '可以先按下面的顺序检查，并逐项验证。',
    items: [
      '核对错误出现的位置',
      '检查相关代码与配置',
      '运行测试，确认修改效果',
    ],
  },
  {
    icon: Users,
    title: '日常协作',
    description: '把需求交给合适的助手，集中查看进展。',
    prompt: '帮我把这些会议记录整理成一份行动清单。',
    file: '会议记录.md',
    reply: '已按事项整理好清单，负责人和时间需要你再确认。',
    items: [
      '汇总本次讨论的决定',
      '列出待办与依赖事项',
      '标出需要进一步确认的信息',
    ],
  },
];

export function ProductOverview() {
  const [selected, setSelected] = useState(0);
  const scenario = scenarios[selected];

  return (
    <>
      <section
        className="landing-section"
        id="capabilities"
        aria-labelledby="capabilities-heading"
      >
        <div className="landing-section-heading">
          <span className="landing-eyebrow">为真实工作而构建</span>
          <h2 id="capabilities-heading">不止于对话，也能一起做事</h2>
          <p>把分散的工具与上下文，放回你的工作节奏。</p>
        </div>
        <div className="landing-feature-grid">
          {[
            {
              icon: MessageSquare,
              title: '对话就是起点',
              text: '从一个问题、一份文件开始，在同一段对话中继续推进。',
              label: '对话与文件',
            },
            {
              icon: Users,
              title: '各有所长的 AI 团队',
              text: '为不同任务配置助手，让角色、知识和工具各尽其用。',
              label: '多助手协作',
            },
            {
              icon: ShieldCheck,
              title: '工作由你掌握',
              text: '自己部署和管理数据，在需要时查看进展、确认工具授权。',
              label: '自主部署与授权',
            },
          ].map(({ icon: Icon, title, text, label }) => (
            <article className="landing-feature" key={title}>
              <span className="landing-feature-icon">
                <Icon size={23} strokeWidth={1.7} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
              <span className="landing-feature-label">
                <Check size={14} />
                {label}
              </span>
            </article>
          ))}
        </div>
      </section>

      <section
        className="landing-section landing-scenarios"
        id="scenarios"
        aria-labelledby="scenarios-heading"
      >
        <div className="landing-scenario-intro">
          <span className="landing-eyebrow">从日常的小事开始</span>
          <h2 id="scenarios-heading">
            你的工作，
            <br />
            有了新的搭档
          </h2>
          <p>
            少一些来回切换，多一些专注。
            <br />
            选择一个场景，看看可以怎样开始。
          </p>
          <div className="landing-scenario-options" aria-label="切换产品示例">
            {scenarios.map(({ icon: Icon, title, description }, index) => (
              <button
                type="button"
                key={title}
                aria-pressed={selected === index}
                onClick={() => setSelected(index)}
              >
                <Icon size={21} strokeWidth={1.7} />
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
                {selected === index && (
                  <span className="landing-option-indicator" />
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="landing-preview-wrap">
          <div className="landing-preview" aria-label="OpenDot 工作台示例">
            <div className="landing-preview-bar">
              <span className="landing-preview-brand">
                <img src={appIconUrl} alt="" />
                OpenDot
              </span>
              <span className="landing-preview-tag">产品示例</span>
            </div>
            <div className="landing-preview-body">
              <div className="landing-preview-rail" aria-hidden="true">
                <MessageSquare size={17} />
                <FolderOpen size={17} />
                <Users size={17} />
              </div>
              <div className="landing-preview-conversation" aria-live="polite">
                <div className="landing-preview-user">{scenario.prompt}</div>
                <div className="landing-preview-file">
                  <FileText size={18} />
                  <span>
                    {scenario.file}
                    <small>工作区文件</small>
                  </span>
                  <CheckCheck size={15} />
                </div>
                <div className="landing-preview-reply">
                  <div className="landing-preview-assistant">
                    <img src={appIconUrl} alt="" />
                    <strong>你的 Dot</strong>
                    <Sparkles size={13} />
                  </div>
                  <p>{scenario.reply}</p>
                  <ul>
                    {scenario.items.map((item) => (
                      <li key={item}>
                        <Check size={14} />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="landing-preview-composer" aria-hidden="true">
                  <Plus size={17} />
                  <span>继续和你的 Dot 聊聊…</span>
                  <ArrowUp size={19} />
                </div>
              </div>
            </div>
          </div>
          <p className="landing-preview-caption">
            交互示意，内容为示例。实际结果取决于模型、文件与已授权的工具。
          </p>
        </div>
      </section>
    </>
  );
}
