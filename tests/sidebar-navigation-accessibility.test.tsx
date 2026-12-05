// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  productNavActive,
  workRailPath,
} from '../web/src/components/layout/nav-routing';

vi.mock('../web/src/stores/billing', () => ({
  useBillingStore: (select: (value: { billingEnabled: boolean }) => unknown) =>
    select({ billingEnabled: false }),
}));
vi.mock('../web/src/stores/goals', () => ({
  useGoalsAvailability: (select: (value: { enabled: boolean }) => unknown) =>
    select({ enabled: false }),
}));
vi.mock('../web/src/components/common/BugReportDialog', () => ({
  BugReportDialog: () => null,
}));

const { SidebarNavigationLink, SidebarNavigationButton } =
  await import('../web/src/components/layout/SidebarNavigationItem');
const { AdvancedNavigation } =
  await import('../web/src/components/layout/AdvancedNavigation');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

function Navigation({ goalsEnabled = false }: { goalsEnabled?: boolean }) {
  const location = useLocation();
  const active = (path: string) =>
    productNavActive(path, location.pathname, location.search);
  return createElement(
    'nav',
    { 'aria-label': '工作台导航' },
    createElement(
      SidebarNavigationLink,
      {
        to: workRailPath(goalsEnabled, 'work'),
        active: active(workRailPath(goalsEnabled, 'work')),
        'aria-label': '我的工作',
      },
      '我的工作',
    ),
    createElement(
      SidebarNavigationLink,
      {
        to: workRailPath(goalsEnabled, 'attention'),
        active: active(workRailPath(goalsEnabled, 'attention')),
        'aria-label': '需要你处理',
      },
      '需要你处理',
    ),
    createElement(AdvancedNavigation, {
      active: [
        '/capabilities',
        '/agent-profiles',
        '/usage',
        '/billing',
        '/memory',
      ].some(active),
    }),
    createElement(
      SidebarNavigationLink,
      { to: '/settings', active: active('/settings'), 'aria-label': '设置' },
      '设置',
    ),
  );
}

async function mount(route: string, goalsEnabled = false) {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [route] },
        createElement(Navigation, { goalsEnabled }),
      ),
    );
  });
}
function item(label: string): HTMLElement {
  const target = host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  expect(target).not.toBeNull();
  return target!;
}
function selectedLabels() {
  return [...host.querySelectorAll('[aria-current="page"]')].map((node) =>
    node.getAttribute('aria-label'),
  );
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}

test.each([false, true])(
  'work and attention share a destination but only the current query is selected (Goals=%s)',
  async (goalsEnabled) => {
    await mount(workRailPath(goalsEnabled, 'work'), goalsEnabled);
    expect(selectedLabels()).toEqual(['我的工作']);
    expect(item('我的工作').tagName).toBe('A');
    expect(item('需要你处理').getAttribute('href')).toBe(
      workRailPath(goalsEnabled, 'attention'),
    );

    await click(item('需要你处理'));
    expect(selectedLabels()).toEqual(['需要你处理']);
    expect(item('我的工作').hasAttribute('aria-current')).toBe(false);

    await click(item('我的工作'));
    expect(selectedLabels()).toEqual(['我的工作']);
    expect(item('需要你处理').hasAttribute('aria-current')).toBe(false);
  },
);

test.each(['/settings?tab=profile', '/settings/security'])(
  'settings remains selected for its own tab or nested route: %s',
  async (route) => {
    await mount(route);
    expect(selectedLabels()).toEqual(['设置']);
    expect(item('高级功能').hasAttribute('aria-current')).toBe(false);
  },
);

test('a similarly named path does not select settings', async () => {
  await mount('/settings-other');
  expect(selectedLabels()).toEqual([]);
});

test('advanced trigger retains one current destination when its menu opens and navigates', async () => {
  await mount('/capabilities/smart-home');
  expect(selectedLabels()).toEqual(['高级功能']);
  const trigger = item('高级功能');
  expect(trigger.tagName).toBe('BUTTON');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');

  await click(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const menu = document.querySelector('nav[aria-label="高级功能目录"]');
  expect(menu).not.toBeNull();
  expect(menu!.querySelector('[aria-current="page"]')).toBeNull();
  expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  const capabilities = menu!.querySelector<HTMLAnchorElement>(
    'a[href="/capabilities"]',
  );
  expect(capabilities).not.toBeNull();
  await click(capabilities!);
  expect(selectedLabels()).toEqual(['高级功能']);
  expect(trigger.getAttribute('aria-expanded')).toBe('false');

  await click(item('我的工作'));
  expect(selectedLabels()).toEqual(['我的工作']);
  expect(item('高级功能').hasAttribute('aria-current')).toBe(false);
});

test('shared button forwards native focus, disabled state and ref for menu triggers', async () => {
  const ref = createRef<HTMLButtonElement>();
  const onClick = vi.fn();
  await act(async () => {
    root.render(
      createElement(
        SidebarNavigationButton,
        {
          ref,
          active: true,
          disabled: true,
          onClick,
          'aria-label': '测试入口',
        },
        '测试入口',
      ),
    );
  });
  expect(ref.current?.tagName).toBe('BUTTON');
  expect(ref.current?.disabled).toBe(true);
  expect(ref.current?.getAttribute('aria-current')).toBe('page');
  await click(ref.current!);
  expect(onClick).not.toHaveBeenCalled();

  await act(async () => {
    root.render(
      createElement(
        SidebarNavigationButton,
        { ref, onClick, 'aria-label': '测试入口' },
        '测试入口',
      ),
    );
  });
  ref.current!.focus();
  expect(document.activeElement).toBe(ref.current);
  expect(ref.current?.hasAttribute('aria-current')).toBe(false);
  await click(ref.current!);
  expect(onClick).toHaveBeenCalledTimes(1);
});
