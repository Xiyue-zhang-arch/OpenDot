// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('../web/src/stores/chat', () => ({
  useChatStore: { getState: () => ({ deleteMessage: vi.fn() }) },
}));
vi.mock('../web/src/api/client', () => ({
  api: { get: vi.fn(), put: vi.fn() },
}));
vi.mock('../web/src/utils/toast', () => ({ showToast: vi.fn() }));
import { MessageContextMenu } from '../web/src/components/chat/MessageContextMenu';

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

async function mount() {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const onClose = vi.fn();
  const onDetails = vi.fn();
  await act(async () =>
    root!.render(
      <MessageContextMenu
        content="synthetic"
        position={{ x: 20, y: 20 }}
        onClose={onClose}
        onDetails={onDetails}
      />,
    ),
  );
  const items = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[aria-label="消息操作"] button',
    ),
  ];
  return { items, onClose, onDetails };
}

async function press(key: string) {
  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

test('arrow keys wrap and skip unavailable actions; Home and End reach the ends', async () => {
  const { items } = await mount();
  expect(document.activeElement).toBe(items[0]);
  items[1].disabled = true;
  await press('ArrowDown');
  expect(document.activeElement).toBe(items[2]);
  await press('ArrowDown');
  expect(document.activeElement).toBe(items[0]);
  await press('ArrowUp');
  expect(document.activeElement).toBe(items[2]);
  await press('Home');
  expect(document.activeElement).toBe(items[0]);
  await press('End');
  expect(document.activeElement).toBe(items[2]);
});

test('Escape and Tab leave the action popup without executing an action', async () => {
  const { onClose, onDetails } = await mount();
  await press('Escape');
  expect(onClose).toHaveBeenCalledTimes(1);
  await press('Tab');
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onDetails).not.toHaveBeenCalled();
});
