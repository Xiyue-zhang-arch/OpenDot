import type { Dispatcher } from 'undici';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
  storeMessage: vi.fn(),
  broadcast: vi.fn(),
  notify: vi.fn(),
  saveReplyToken: vi.fn(),
  loadReplyTokens: vi.fn(() => new Map<string, string>()),
}));
vi.mock('../src/db.js', () => ({
  storeChatMetadata: vi.fn(),
  updateChatName: vi.fn(),
  storeMessageDirect: state.storeMessage,
}));
vi.mock('../src/web.js', () => ({ broadcastNewMessage: state.broadcast }));
vi.mock('../src/message-notifier.js', () => ({
  notifyNewImMessage: state.notify,
}));
vi.mock('../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../src/wechat-reply-context.js', () => ({
  loadWeChatReplyTokens: state.loadReplyTokens,
  saveWeChatReplyToken: state.saveReplyToken,
}));
const { createWeChatConnection } = await import('../src/wechat.js');
type Connection = ReturnType<typeof createWeChatConnection>;
const connections: Connection[] = [];

function message(id: number, content = '整理论文目录') {
  return {
    message_id: id,
    from_user_id: 'paired-user',
    create_time_ms: Date.now(),
    message_type: 1,
    context_token: 'synthetic-private-reply-token',
    item_list: [{ type: 1, text_item: { text: content } }],
  };
}
function fixture(batches: ReturnType<typeof message>[][]) {
  const sentClientIds: string[] = [];
  const cursors: string[] = [];
  let batchIndex = 0;
  const fetchMock = vi.fn(async (url: string, init?: any) => {
    if (url.endsWith('/sendmessage')) {
      sentClientIds.push(JSON.parse(init.body).msg.client_id);
      return Response.json({ ret: 0 });
    }
    if (url.endsWith('/getupdates')) {
      cursors.push(JSON.parse(init.body).get_updates_buf);
      if (batchIndex < batches.length)
        return Response.json({
          msgs: batches[batchIndex++],
          get_updates_buf: 'cursor-accepted',
        });
      return new Promise<Response>((_resolve, reject) => {
        const abort = () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        if (init.signal.aborted) abort();
        else init.signal.addEventListener('abort', abort, { once: true });
      });
    }
    throw new Error('Unexpected synthetic endpoint');
  });
  const connection = createWeChatConnection(
    {
      botToken: 'synthetic-bot-token',
      ilinkBotId: 'synthetic-bot',
      getUpdatesBuf: 'cursor-before',
      logContext: { userId: 'owner', accountId: 'account-a' },
    },
    {
      fetch: fetchMock as any,
      createDispatcher: () =>
        ({ close: async () => undefined }) as unknown as Dispatcher,
      random: () => 0.5,
    },
  );
  connections.push(connection);
  return { connection, fetchMock, sentClientIds, cursors };
}
const baseOpts = () => ({
  onNewChat: vi.fn(),
  isChatAuthorized: () => true,
  normalizeIncomingJid: (jid: string) => jid + '#account:account-a',
  resolveEffectiveChatJid: () => ({ effectiveJid: 'web:paper', agentId: null }),
});

describe('WeChat durable group task ingress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    state.loadReplyTokens.mockReturnValue(new Map());
    state.saveReplyToken.mockImplementation(() => undefined);
  });
  afterEach(async () => {
    for (const connection of connections.splice(0))
      await connection.disconnect();
    vi.useRealTimers();
  });

  test('authorized tasks are consumed with a stable provider identity before the private runner', async () => {
    const { connection } = fixture([[message(7)]]);
    const onInboundTask = vi.fn(async () => true);
    const onAgentMessage = vi.fn();
    await connection.connect({ ...baseOpts(), onInboundTask, onAgentMessage });
    await vi.advanceTimersByTimeAsync(0);
    expect(onInboundTask).toHaveBeenCalledWith(
      expect.objectContaining({
        chatJid: 'wechat:paired-user#account:account-a',
        messageId: 'mid:7',
        content: '整理论文目录',
        senderImId: 'paired-user',
      }),
    );
    expect(state.saveReplyToken).toHaveBeenCalledWith(
      JSON.stringify(['owner', 'account-a', 'synthetic-bot']),
      'paired-user',
      'synthetic-private-reply-token',
    );
    expect(state.storeMessage).not.toHaveBeenCalled();
    expect(onAgentMessage).not.toHaveBeenCalled();
  });

  test('pairing and unpaired messages never enter the task consumer', async () => {
    const { connection } = fixture([
      [message(1, '/pair TEST-CODE'), message(2)],
    ]);
    const onInboundTask = vi.fn(async () => true);
    const onPairAttempt = vi.fn(async () => true);
    await connection.connect({
      ...baseOpts(),
      isChatAuthorized: () => false,
      onInboundTask,
      onPairAttempt,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(onPairAttempt).toHaveBeenCalledTimes(1);
    expect(onInboundTask).not.toHaveBeenCalled();
    expect(state.saveReplyToken).not.toHaveBeenCalled();
    expect(state.storeMessage).not.toHaveBeenCalled();
  });

  test.each(['/team 论文协作群', '/approve approval-id', '/deny approval-id'])(
    'task control %s precedes legacy command processing',
    async (content) => {
      const { connection } = fixture([[message(9, content)]]);
      const onCommand = vi.fn(async () => 'legacy command reply');
      const onInboundTask = vi.fn(async () => true);
      await connection.connect({ ...baseOpts(), onCommand, onInboundTask });
      await vi.advanceTimersByTimeAsync(0);
      expect(onInboundTask).toHaveBeenCalledTimes(1);
      expect(onCommand).not.toHaveBeenCalled();
      expect(state.storeMessage).not.toHaveBeenCalled();
    },
  );

  test('an unconsumed message keeps the existing private conversation behavior', async () => {
    const { connection } = fixture([[message(11)]]);
    const onInboundTask = vi.fn(async () => false);
    await connection.connect({ ...baseOpts(), onInboundTask });
    await vi.advanceTimersByTimeAsync(0);
    expect(state.storeMessage).toHaveBeenCalledTimes(1);
    expect(state.storeMessage.mock.calls[0][1]).toBe('web:paper');
    expect(state.broadcast).toHaveBeenCalledTimes(1);
    expect(state.notify).toHaveBeenCalledTimes(1);
  });

  test('failed durable acceptance retains the cursor and replays only the failed input identity', async () => {
    const batch = [message(20), message(21)];
    const { connection, cursors } = fixture([batch, batch]);
    const onUpdatesBuf = vi.fn();
    const onInboundTask = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('Synthetic durable commit interruption'))
      .mockResolvedValueOnce(true);
    await connection.connect({ ...baseOpts(), onInboundTask, onUpdatesBuf });
    await vi.advanceTimersByTimeAsync(0);
    expect(onUpdatesBuf).not.toHaveBeenCalled();
    expect(connection.getUpdatesBuf()).toBe('cursor-before');
    await vi.advanceTimersByTimeAsync(3000);
    expect(onInboundTask.mock.calls.map(([input]) => input.messageId)).toEqual([
      'mid:20',
      'mid:21',
      'mid:21',
    ]);
    expect(cursors.slice(0, 2)).toEqual(['cursor-before', 'cursor-before']);
    expect(onUpdatesBuf).toHaveBeenCalledWith('cursor-accepted');
    expect(state.storeMessage).not.toHaveBeenCalled();
  });

  test('reply token persistence failure retains the input until it can be saved', async () => {
    const batch = [message(30)];
    const { connection } = fixture([batch, batch]);
    const onInboundTask = vi.fn(async () => true);
    const onUpdatesBuf = vi.fn();
    state.saveReplyToken.mockImplementationOnce(() => {
      throw new Error('Synthetic disk failure');
    });
    await connection.connect({ ...baseOpts(), onInboundTask, onUpdatesBuf });
    await vi.advanceTimersByTimeAsync(0);
    expect(onInboundTask).not.toHaveBeenCalled();
    expect(onUpdatesBuf).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(onInboundTask).toHaveBeenCalledTimes(1);
    expect(onUpdatesBuf).toHaveBeenCalledWith('cursor-accepted');
  });

  test('outbound text returns only API-accepted client IDs and rejects an offline sender', async () => {
    const { connection, sentClientIds } = fixture([[message(40)]]);
    await connection.connect({
      ...baseOpts(),
      onInboundTask: async () => true,
    });
    await vi.advanceTimersByTimeAsync(0);
    const acceptance = await connection.sendMessage(
      'paired-user',
      'x'.repeat(4100),
    );
    expect(sentClientIds.length).toBeGreaterThan(1);
    expect(acceptance).toBe(sentClientIds.join(','));
    await connection.disconnect();
    await expect(
      connection.sendMessage('paired-user', 'must not silently succeed'),
    ).rejects.toThrow('not running');
  });

  test('restores an account-bound reply token before any new incoming message', async () => {
    state.loadReplyTokens.mockReturnValue(
      new Map([['paired-user', 'synthetic-restored-reply-token']]),
    );
    const { connection, sentClientIds } = fixture([[]]);
    await connection.connect(baseOpts());
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.hasReplyContext('paired-user')).toBe(true);
    expect(connection.hasReplyContext('unpaired-user')).toBe(false);
    await expect(
      connection.sendMessage('paired-user', 'Recovered task result'),
    ).resolves.toEqual(expect.any(String));
    expect(sentClientIds).toHaveLength(1);
    expect(state.storeMessage).not.toHaveBeenCalled();
    expect(state.loadReplyTokens).toHaveBeenCalledWith(
      JSON.stringify(['owner', 'account-a', 'synthetic-bot']),
    );
    await connection.disconnect();
    expect(connection.hasReplyContext('paired-user')).toBe(false);
  });

  test('an unreadable reply-token cache prevents startup before polling or outbound effects', async () => {
    state.loadReplyTokens.mockImplementationOnce(() => {
      throw new Error('Synthetic encrypted-cache authentication failure');
    });
    const { connection, fetchMock } = fixture([[]]);
    await expect(connection.connect(baseOpts())).rejects.toThrow(
      'encrypted-cache authentication failure',
    );
    expect(connection.isRunning()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
