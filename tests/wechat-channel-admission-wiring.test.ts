import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { IMChannelConnectOpts } from '../src/im-channel.js';
import type { WeChatConnectOpts } from '../src/wechat.js';

const capture = vi.hoisted(() => ({
  connectOpts: null as WeChatConnectOpts | null,
}));

vi.mock('../src/wechat.js', () => ({
  createWeChatConnection: () => ({
    async connect(opts: WeChatConnectOpts) {
      capture.connectOpts = opts;
    },
    async disconnect() {},
    async sendMessage() {
      return 'synthetic-client-ack';
    },
    async sendImage() {},
    async sendFile() {},
    async sendTyping() {},
    isRunning: () => true,
    isConnected: () => true,
    getUpdatesBuf: () => '',
  }),
}));

const { createWeChatChannel } = await import('../src/im-channel.js');
const { IMConnectionManager } = await import('../src/im-manager.js');

describe('WeChat admission and lifecycle wiring', () => {
  beforeEach(() => {
    capture.connectOpts = null;
  });

  test('adapter forwards authorization, pairing, and connection state callbacks', async () => {
    const isChatAuthorized = vi.fn(() => true);
    const onPairAttempt = vi.fn(async () => true);
    const onConnectionStateChange = vi.fn();
    const onInboundTask = vi.fn(async () => true);
    const opts: IMChannelConnectOpts = {
      onReady: vi.fn(),
      onNewChat: vi.fn(),
      isChatAuthorized,
      onPairAttempt,
      onWeChatConnectionStateChange: onConnectionStateChange,
      onInboundTask,
    };
    const channel = createWeChatChannel({
      botToken: 'token',
      ilinkBotId: 'bot',
    });

    await expect(channel.connect(opts)).resolves.toBe(true);

    expect(capture.connectOpts?.isChatAuthorized).toBe(isChatAuthorized);
    expect(capture.connectOpts?.onPairAttempt).toBe(onPairAttempt);
    expect(capture.connectOpts?.onConnectionStateChange).toBe(
      onConnectionStateChange,
    );
    expect(capture.connectOpts?.onInboundTask).toBe(onInboundTask);
    await expect(channel.sendMessage('contact', 'reply')).resolves.toBe(
      'synthetic-client-ack',
    );
    await channel.disconnect();
    await expect(channel.sendMessage('contact', 'offline')).rejects.toThrow(
      'not connected',
    );
  });

  test('manager account-scopes WeChat admission callbacks and forwards expiry', async () => {
    const manager = new IMConnectionManager();
    const isChatAuthorized = vi.fn(() => true);
    const onPairAttempt = vi.fn(async () => true);
    const onConnectionStateChange = vi.fn();

    await manager.connectUserWeChat(
      'owner',
      { botToken: 'token', ilinkBotId: 'bot' },
      vi.fn(),
      {
        accountId: 'wechat-account',
        scopeIncomingJids: true,
        isChatAuthorized,
        onPairAttempt,
        onConnectionStateChange,
      },
    );

    expect(capture.connectOpts?.isChatAuthorized?.('wechat:contact')).toBe(
      true,
    );
    expect(isChatAuthorized).toHaveBeenCalledWith(
      'wechat:contact#account:wechat-account',
    );
    await capture.connectOpts?.onPairAttempt?.(
      'wechat:contact',
      'Contact',
      'PAIR-CODE',
    );
    expect(onPairAttempt).toHaveBeenCalledWith(
      'wechat:contact#account:wechat-account',
      'Contact',
      'PAIR-CODE',
    );

    capture.connectOpts?.onConnectionStateChange?.({
      status: 'expired',
      error: 'errcode -14',
    });
    expect(onConnectionStateChange).toHaveBeenCalledWith({
      status: 'expired',
      error: 'errcode -14',
    });
    await manager.disconnectAll();
  });

  test('one iLink bot identity cannot be polled by two accounts', async () => {
    const manager = new IMConnectionManager();
    await expect(
      manager.connectUserWeChat(
        'owner-a',
        { botToken: 'token-a', ilinkBotId: 'same-ilink-bot' },
        vi.fn(),
        { accountId: 'wechat-account-a' },
      ),
    ).resolves.toBe(true);

    await expect(
      manager.connectUserWeChat(
        'owner-b',
        { botToken: 'token-b', ilinkBotId: 'same-ilink-bot' },
        vi.fn(),
        { accountId: 'wechat-account-b' },
      ),
    ).rejects.toThrow('already connected by another channel account');

    await manager.disconnectAll();
  });

  test('manager scopes inbound tasks and propagates their acceptance acknowledgement', async () => {
    const manager = new IMConnectionManager();
    const onInboundTask = vi.fn(async () => true);
    await manager.connectUserWeChat(
      'owner',
      { botToken: 'token', ilinkBotId: 'inbound-task-bot' },
      vi.fn(),
      { accountId: 'task-account', scopeIncomingJids: true, onInboundTask },
    );
    const input = {
      chatJid: 'wechat:contact',
      messageId: 'mid:7',
      content: 'task',
      senderName: 'Contact',
      senderImId: 'contact',
      timestamp: new Date().toISOString(),
    };
    await expect(capture.connectOpts?.onInboundTask?.(input)).resolves.toBe(
      true,
    );
    expect(onInboundTask).toHaveBeenCalledWith({
      ...input,
      chatJid: 'wechat:contact#account:task-account',
    });
    // Scope normalization is idempotent when the connector already normalized it.
    await capture.connectOpts?.onInboundTask?.({
      ...input,
      chatJid: 'wechat:contact#account:task-account',
    });
    expect(onInboundTask.mock.calls.at(-1)?.[0].chatJid).toBe(
      'wechat:contact#account:task-account',
    );
    manager.pauseInbound();
    await capture.connectOpts?.onInboundTask?.(input);
    expect(onInboundTask).toHaveBeenCalledTimes(2);
    await manager.disconnectAll();
  });
});
