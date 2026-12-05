import { useLayoutEffect, useRef } from 'react';
import { NavLink, Navigate, useParams } from 'react-router-dom';
import { Home, Plug, Puzzle, Server } from 'lucide-react';
import '../styles/capabilities.css';

import { McpServersPage } from './McpServersPage';
import { PluginsPage } from './PluginsPage';
import { SmartHomePage } from './SmartHomePage';
import { SkillsPage } from './SkillsPage';

const sections = [
  { key: 'smart-home', label: '智能家居 (Smart Home)', icon: Home },
  { key: 'skills', label: 'Skills 技能', icon: Puzzle },
  { key: 'mcp', label: 'MCP 服务器', icon: Server },
  { key: 'plugins', label: 'Plugins 插件', icon: Plug },
] as const;

export function CapabilitiesPage() {
  const { section } = useParams<{ section?: string }>();
  const pageRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // AppLayout owns vertical scrolling. A new category should start at its
    // heading rather than inherit the previous resource page's scroll offset.
    const scrollRoot = pageRef.current?.closest<HTMLElement>(
      '[data-app-scroll-root]',
    );
    if (scrollRoot) scrollRoot.scrollTop = 0;

    const tabs = pageRef.current?.querySelector<HTMLElement>(
      '.capabilities-page__tabs',
    );
    const current = tabs?.querySelector<HTMLElement>('[aria-current="page"]');
    if (tabs && current) {
      const left = current.offsetLeft;
      const right = left + current.offsetWidth;
      if (left < tabs.scrollLeft) tabs.scrollLeft = left;
      else if (right > tabs.scrollLeft + tabs.clientWidth)
        tabs.scrollLeft = right - tabs.clientWidth;
    }
  }, [section]);

  if (!section) return <Navigate to="/capabilities/skills" replace />;
  if (!sections.some((item) => item.key === section)) {
    return <Navigate to="/capabilities/skills" replace />;
  }

  return (
    <div ref={pageRef} className="product-advanced-page capabilities-page">
      <header className="capabilities-page__header">
        <div className="capabilities-page__navigation">
          <span className="capabilities-page__label">能力库</span>
          <nav className="capabilities-page__tabs" aria-label="能力库分类">
            {sections.map(({ key, label, icon: Icon }) => (
              <NavLink
                key={key}
                to={`/capabilities/${key}`}
                className={({ isActive }) =>
                  `capabilities-page__tab${isActive ? ' is-active' : ''}`
                }
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      {section !== 'smart-home' && (
        <p className="capabilities-page__hint">
          管理 Dot 可以使用的技能、工具与外部连接。
        </p>
      )}

      <div className="capabilities-page__content">
        {section === 'skills' && <SkillsPage />}
        {section === 'mcp' && <McpServersPage />}
        {section === 'smart-home' && <SmartHomePage />}
        {section === 'plugins' && <PluginsPage />}
      </div>
    </div>
  );
}
