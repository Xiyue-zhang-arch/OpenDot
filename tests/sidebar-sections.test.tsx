// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { SidebarSection } from '../web/src/components/layout/SidebarSection';
vi.mock('../web/src/components/common/BotIdentityAvatar', () => ({
  BotIdentityAvatar: () => <span>头像</span>,
}));
import { WorkspaceNavigationItem } from '../web/src/components/layout/WorkspaceNavigationItem';

let host: HTMLDivElement;
let root: Root;
async function render(node: React.ReactNode) {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(node));
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove();
});
test('Dot and group sections start expanded while management starts collapsed', async () => {
  await render(
    <>
      <SidebarSection title="Dot 助手" defaultExpanded>
        Dot
      </SidebarSection>
      <SidebarSection title="群聊" defaultExpanded>
        群
      </SidebarSection>
      <SidebarSection title="工作区与会话管理">管理</SidebarSection>
    </>,
  );
  expect(
    [...host.querySelectorAll('button')].map((b) =>
      b.getAttribute('aria-expanded'),
    ),
  ).toEqual(['true', 'true', 'false']);
  const button = host.querySelector('button')!;
  await act(async () => button.click());
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(
    document.getElementById(button.getAttribute('aria-controls')!)?.hidden,
  ).toBe(true);
});
test('search exposes matching results without changing the default folded state', async () => {
  await render(
    <SidebarSection title="工作区与会话管理" expandForSearch>
      管理
    </SidebarSection>,
  );
  expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe(
    'true',
  );
  await act(async () =>
    root.render(<SidebarSection title="工作区与会话管理">管理</SidebarSection>),
  );
  expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe(
    'false',
  );
});
test('workspace and recent sections start folded and header creation does not toggle them', async () => {
  const create = vi.fn();
  await render(
    <>
      <SidebarSection
        title="工作区"
        action={
          <button aria-label="新建工作区" onClick={create}>
            +
          </button>
        }
      >
        工作区列表
      </SidebarSection>
      <SidebarSection title="最近会话">会话列表</SidebarSection>
    </>,
  );
  const toggles = [...host.querySelectorAll('button[aria-expanded]')];
  expect(toggles.map((button) => button.getAttribute('aria-expanded'))).toEqual(
    ['false', 'false'],
  );
  await act(async () =>
    (
      host.querySelector('button[aria-label="新建工作区"]') as HTMLButtonElement
    ).click(),
  );
  expect(create).toHaveBeenCalledOnce();
  expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
  await act(async () => (toggles[0] as HTMLButtonElement).click());
  expect(toggles[0].getAttribute('aria-expanded')).toBe('true');
  expect(toggles[1].getAttribute('aria-expanded')).toBe('false');
});
test('workspace uses its real name and bound Dot, navigation stays within that workspace', async () => {
  const onSelect = vi.fn();
  await render(
    <WorkspaceNavigationItem
      workspace={{
        jid: 'web:paper',
        folder: 'paper',
        name: '文献阅读',
        agent_profile_id: 'dot-paper',
        agent_profile_name: '论文 Dot',
        added_at: '',
        interaction_mode: 'assistant',
      }}
      active
      onSelect={onSelect}
      onRename={vi.fn()}
      onClear={vi.fn()}
      onDelete={vi.fn()}
      onTogglePin={vi.fn()}
    />,
  );
  expect(host.querySelector('summary')?.textContent).toBe('文献阅读');
  expect(host.querySelector('details')?.open).toBe(false);
  expect(host.querySelector('.sidebar-workspace-dot')?.textContent).toContain(
    '论文 Dot',
  );
  expect(onSelect).not.toHaveBeenCalled();
  await act(async () =>
    (host.querySelector('.sidebar-workspace-dot') as HTMLButtonElement).click(),
  );
  expect(onSelect).toHaveBeenCalledWith('web:paper', 'paper');
});
