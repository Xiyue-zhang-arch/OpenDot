import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from 'vitest';
const root = fs.mkdtempSync(
  path.join(os.tmpdir(), 'opendot-group-channel-service-'),
);
vi.mock('../src/config.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DATA_DIR: root,
  STORE_DIR: path.join(root, 'db'),
  GROUPS_DIR: path.join(root, 'groups'),
}));
const db = await import('../src/db.js');
const groups = await import('../src/bot-groups/store.js');
const handoffs = await import('../src/bot-groups/handoff-store.js');
const discussions = await import('../src/bot-groups/discussion-store.js');
const bridge = await import('../src/bot-groups/channel-bridge-store.js');
const reliability = await import('../src/channel-reliability-store.js');
const { GroupChannelBridgeService } =
  await import('../src/bot-groups/channel-bridge-service.js');
let profile = '';
const services: InstanceType<typeof GroupChannelBridgeService>[] = [];
const raw = () => new Database(path.join(root, 'db/messages.db'));
beforeAll(() => {
  db.initDatabase();
  const stamp = new Date().toISOString();
  db.createUser({
    id: 'alice',
    username: 'alice',
    display_name: 'Alice',
    password_hash: 'fixture',
    role: 'admin',
    status: 'active',
    must_change_password: false,
    created_at: stamp,
    updated_at: stamp,
  });
  profile = db.getOrCreateDefaultAgentProfile('alice').id;
  db.setRegisteredGroup('web:paper', {
    name: 'Paper',
    folder: 'paper',
    created_by: 'alice',
    executionMode: 'host',
    added_at: stamp,
    is_home: false,
  });
  db.assignWorkspaceAgentProfile('paper', profile);
});
beforeEach(() => {
  vi.stubEnv('MINICLAW_BOT_GROUPS', 'true');
  vi.stubEnv('MINICLAW_BOT_HANDOFFS', 'true');
});
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  vi.unstubAllEnvs();
});
afterAll(() => {
  db.closeDatabase();
  fs.rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const stamp = new Date().toISOString();
  const account = db.createChannelAccount({
    owner_user_id: 'alice',
    provider: 'wechat',
    name: randomUUID(),
    secret_ref: 'fixture:' + randomUUID(),
    enabled: true,
    auth_status: 'authorized',
    default_agent_profile_id: profile,
    default_workspace_jid: 'web:paper',
  });
  const sourceJid = `wechat:peer-${randomUUID()}#account:${account.id}`;
  db.setRegisteredGroup(sourceJid, {
    name: 'Paired',
    folder: 'paper',
    created_by: 'alice',
    channel_account_id: account.id,
    target_main_jid: 'web:paper',
    added_at: stamp,
  });
  const connection = raw();
  connection
    .prepare(
      `INSERT INTO agent_channel_mounts(channel_jid,channel_account_id,agent_profile_id,owner_user_id,channel_type,workspace_jid,workspace_folder,created_at,updated_at)
    VALUES(?,?,?,'alice','wechat','web:paper','paper',?,?)
    ON CONFLICT(channel_jid) DO UPDATE SET agent_profile_id=excluded.agent_profile_id,
    owner_user_id=excluded.owner_user_id,channel_account_id=excluded.channel_account_id,
    workspace_jid=excluded.workspace_jid`,
    )
    .run(sourceJid, account.id, profile, stamp, stamp);
  connection.close();
  const groupId = groups.createBotGroup('alice', randomUUID(), {
    name: 'Paper task team',
    workspace_jid: 'web:paper',
  }).group_id;
  let snapshot = groups.getBotGroupSnapshot('alice', groupId);
  const member = snapshot.members.find((member) => member.kind === 'bot')!;
  groups.patchBotGroupMember('alice', groupId, member.id, randomUUID(), {
    scope_workspace_jid: 'web:paper',
    expected_revision: snapshot.revision,
  });
  snapshot = groups.getBotGroupSnapshot('alice', groupId);
  handoffs.grantBotRuntime(
    'alice',
    groupId,
    member.id,
    randomUUID(),
    {
      expected_revision: snapshot.revision,
      expected_member_revision: snapshot.members.find(
        (value) => value.id === member.id,
      )!.revision,
      runtime_kind: 'node-durable',
      tool_capabilities: [],
    },
    () => ({ configFingerprint: 'f'.repeat(64), providerId: 'fixture' }),
  );
  snapshot = groups.getBotGroupSnapshot('alice', groupId);
  discussions.configureDiscussion('alice', groupId, randomUUID(), {
    expected_revision: snapshot.revision,
    enabled: true,
    coordinator_profile_id: profile,
    participant_profile_ids: [profile],
    policy: 'relay-v1',
    max_model_attempts: 8,
  });
  const input = {
    ownerId: 'alice',
    accountId: account.id,
    sourceJid,
    groupId,
    profileId: profile,
  };
  const binding = bridge.setGroupChannelBinding(input);
  const send = vi.fn(async () => 'wechat-api-accepted:fixture');
  const submit = vi.fn(
    (owner: string, group: string, key: string, content: string) =>
      groups.postBotGroupMessage(owner, group, key, { content, mentions: [] }),
  );
  let ready = true;
  const make = () => {
    const service = new GroupChannelBridgeService({
      submit,
      send,
      kick: () => {},
      canSend: () => ready,
      resumeApproval: async () => {},
      stop: async () => {},
    });
    services.push(service);
    return service;
  };
  const message = (
    content = 'List my paper files.',
    messageId = randomUUID(),
  ) => ({
    chatJid: sourceJid,
    messageId,
    content,
    senderName: 'Owner',
    senderImId: 'peer',
    timestamp: new Date().toISOString(),
  });
  return {
    input,
    binding,
    send,
    submit,
    make,
    message,
    setReady: (value: boolean) => {
      ready = value;
    },
  };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for durable projection');
}
function complete(
  request: NonNullable<ReturnType<typeof bridge.getLatestGroupChannelRequest>>,
  text = 'Public result only',
  terminal = true,
) {
  // Simulate only an already-persisted public native result, never a provider.
  const connection = raw();
  const group = connection
    .prepare('SELECT last_seq FROM bot_groups WHERE id=?')
    .get(request.group_id) as { last_seq: number };
  connection
    .prepare(
      `INSERT INTO bot_group_messages(id,group_id,seq,kind,author_kind,author_id,author_name,content,mentions,source,created_at)
    VALUES(?,?,?,'user_message','bot',?,'Paper',?,'[]',?,?)`,
    )
    .run(
      randomUUID(),
      request.group_id,
      group.last_seq + 1,
      profile,
      text,
      JSON.stringify({ run_id: request.run_id }),
      new Date().toISOString(),
    );
  connection
    .prepare('UPDATE bot_groups SET last_seq=last_seq+1 WHERE id=?')
    .run(request.group_id);
  if (terminal) {
    connection
      .prepare(
        "UPDATE bot_group_discussions SET status='completed',completed_at=? WHERE id=?",
      )
      .run(new Date().toISOString(), request.run_id);
  }
  connection.close();
}
test('unbound normal chat keeps the existing private Runner', async () => {
  const f = fixture();
  bridge.disableGroupChannelBinding(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  );
  expect(
    await f.make().handleInbound('alice', f.input.accountId, f.message()),
  ).toBe(false);
  expect(f.submit).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
});
test('one provider input creates one native task, restates it and returns only its public result', async () => {
  const f = fixture(),
    service = f.make(),
    input = f.message();
  expect(await service.handleInbound('alice', f.input.accountId, input)).toBe(
    true,
  );
  await until(() => f.send.mock.calls.length === 1);
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request);
  service.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(2);
  expect((f.send.mock.calls as unknown as [string, string][])[0][1]).toContain(
    input.content,
  );
  expect((f.send.mock.calls as unknown as [string, string][])[1][1]).toContain(
    'Public result only',
  );
  await service.handleInbound('alice', f.input.accountId, input);
  expect(
    groups
      .getBotGroupSnapshot('alice', f.input.groupId)
      .messages.filter((message) => message.author_kind === 'user'),
  ).toHaveLength(1);
  expect(f.send.mock.calls).toHaveLength(2);
});
test('delivery with a lost acceptance is not replayed after bridge restart; status is a new explicit read', async () => {
  const f = fixture();
  f.send.mockRejectedValueOnce(
    new Error('Simulated lost HTTP acknowledgement'),
  );
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  await until(() => f.send.mock.calls.length === 1);
  await service.close();
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  const uncertain = reliability.getUncertainChannelOutboxForTurn(
    request.turn_run_id,
  );
  expect(uncertain?.status).toBe('uncertain');
  complete(request);
  const reopened = f.make();
  reopened.sweep();
  await new Promise((resolve) => setTimeout(resolve, 70));
  expect(f.send.mock.calls).toHaveLength(1);
  const calls = f.submit.mock.calls.length;
  await reopened.handleInbound(
    'alice',
    f.input.accountId,
    f.message('/team status'),
  );
  expect(f.send.mock.calls).toHaveLength(2);
  expect(f.submit.mock.calls).toHaveLength(calls);
  expect(reliability.getChannelOutboxItem(uncertain!.id)?.status).toBe(
    'uncertain',
  );
});
test('an offline account waits without an uncertain send and resumes after becoming ready', async () => {
  const f = fixture();
  f.setReady(false);
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(f.send).not.toHaveBeenCalled();
  f.setReady(true);
  service.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(1);
  expect((f.send.mock.calls as unknown as [string, string][])[0][1]).toContain(
    'Public result only',
  );
  expect(
    (f.send.mock.calls as unknown as [string, string][])[0][1],
  ).not.toContain('需求复述');
});

test('a status query racing recovery shares one final delivery and survives command replay after restart', async () => {
  const f = fixture();
  f.setReady(false);
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request, 'Final coordinator conclusion');
  await service.close();
  expect(f.send).not.toHaveBeenCalled();

  f.setReady(true);
  const recovered = f.make();
  const status = f.message('/team status');
  await Promise.all([
    recovered.handleInbound('alice', f.input.accountId, status),
    recovered.handleInbound('alice', f.input.accountId, status),
    Promise.resolve().then(() => recovered.sweep()),
  ]);
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(1);
  const finalText = (f.send.mock.calls as unknown as [string, string][])[0][1];
  expect(finalText).toContain('Final coordinator conclusion');
  expect(finalText).not.toContain('需求复述');
  expect(f.submit).toHaveBeenCalledTimes(1);

  await recovered.close();
  const reopened = f.make();
  await reopened.handleInbound('alice', f.input.accountId, status);
  reopened.sweep();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(f.send.mock.calls).toHaveLength(1);
  expect(f.submit).toHaveBeenCalledTimes(1);
});

test('a status command associated while offline keeps its shared final delivery across restart', async () => {
  const f = fixture();
  f.setReady(false);
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request, 'Recovered final result');

  const status = f.message('/team status');
  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send).not.toHaveBeenCalled();
  expect(bridge.getGroupChannelRequest(request.id)?.state).toBe('pending');
  await service.close();

  f.setReady(true);
  const reopened = f.make();
  await Promise.all([
    reopened.handleInbound('alice', f.input.accountId, status),
    Promise.resolve().then(() => reopened.sweep()),
  ]);
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(1);
  expect((f.send.mock.calls as unknown as [string, string][])[0][1]).toContain(
    'Recovered final result',
  );
  expect(f.submit).toHaveBeenCalledTimes(1);

  await reopened.handleInbound('alice', f.input.accountId, status);
  reopened.sweep();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(f.send.mock.calls).toHaveLength(1);
  expect(f.submit).toHaveBeenCalledTimes(1);
});

test('an offline running-status command can acquire a durable final association after completion', async () => {
  const f = fixture();
  f.setReady(false);
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  const status = f.message('/team status');
  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send).not.toHaveBeenCalled();

  const connection = raw();
  let command: { id: string; status: string; correlation_id: string | null };
  try {
    command = connection
      .prepare(
        'SELECT id,status,correlation_id FROM turn_runs WHERE source_jid=? AND id<>?',
      )
      .get(f.input.sourceJid, request.turn_run_id) as typeof command;
    expect(command).toMatchObject({ status: 'queued', correlation_id: null });
    expect(
      connection
        .prepare(
          'SELECT count(*) AS count FROM channel_outbox WHERE turn_run_id=?',
        )
        .get(command.id),
    ).toEqual({ count: 0 });
  } finally {
    connection.close();
  }

  complete(request, 'Final result after the earlier running-status query');
  await service.close();
  f.setReady(true);
  const reopened = f.make();
  reopened.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  await reopened.handleInbound('alice', f.input.accountId, status);
  expect(f.send.mock.calls).toHaveLength(1);
  expect((f.send.mock.calls as unknown as [string, string][])[0][1]).toContain(
    'Final result after the earlier running-status query',
  );
  expect(reliability.getChannelTurnRun(command!.id)?.correlationId).toBe(
    request.id,
  );
  expect(f.submit).toHaveBeenCalledTimes(1);

  await reopened.close();
  const restarted = f.make();
  await restarted.handleInbound('alice', f.input.accountId, status);
  restarted.sweep();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(f.send.mock.calls).toHaveLength(1);
  expect(f.submit).toHaveBeenCalledTimes(1);
});

test('a fresh status query after completion returns one explicit reply without submitting another task', async () => {
  const f = fixture();
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  await until(() => f.send.mock.calls.length === 1);
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request, 'Completed task result');
  service.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(2);

  await new Promise((resolve) => setTimeout(resolve, 2));
  const status = f.message('/team status');
  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send.mock.calls).toHaveLength(3);
  expect((f.send.mock.calls as unknown as [string, string][])[2][1]).toContain(
    'Completed task result',
  );
  expect(f.submit).toHaveBeenCalledTimes(1);

  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send.mock.calls).toHaveLength(3);
  await new Promise((resolve) => setTimeout(resolve, 2));
  await service.handleInbound(
    'alice',
    f.input.accountId,
    f.message('/team status'),
  );
  expect(f.send.mock.calls).toHaveLength(4);
  expect(f.submit).toHaveBeenCalledTimes(1);
});

test('a new status message with an older provider timestamp still returns the completed result', async () => {
  const f = fixture();
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  await until(() => f.send.mock.calls.length === 1);
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(request, 'Result remains available to explicit queries');
  service.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  expect(f.send.mock.calls).toHaveLength(2);

  const status = {
    ...f.message('/team status'),
    timestamp: new Date(Date.now() - 60_000).toISOString(),
  };
  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send.mock.calls).toHaveLength(3);
  expect((f.send.mock.calls as unknown as [string, string][])[2][1]).toContain(
    'Result remains available to explicit queries',
  );
  await service.handleInbound('alice', f.input.accountId, status);
  expect(f.send.mock.calls).toHaveLength(3);
  expect(f.submit).toHaveBeenCalledTimes(1);
});

test('terminal delivery retains the latest coordinator conclusion without obsolete approval progress', async () => {
  const f = fixture();
  f.setReady(false);
  const service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  complete(
    request,
    'Earlier progress: still awaiting artifact approval',
    false,
  );
  complete(request, 'Final review: the approved artifact is saved');
  await service.close();

  f.setReady(true);
  const recovered = f.make();
  recovered.sweep();
  await until(
    () => bridge.getGroupChannelRequest(request.id)?.state === 'settled',
  );
  const finalText = (f.send.mock.calls as unknown as [string, string][]).at(
    -1,
  )![1];
  expect(finalText).toContain('Final review: the approved artifact is saved');
  expect(finalText).not.toContain('Earlier progress');
  expect(finalText).not.toContain('still awaiting artifact approval');
  expect(f.send.mock.calls).toHaveLength(1);
});
test('revoking the paired group binding stops later projection without falling back to another account', async () => {
  const f = fixture(),
    service = f.make();
  await service.handleInbound('alice', f.input.accountId, f.message());
  await until(() => f.send.mock.calls.length === 1);
  const request = bridge.getLatestGroupChannelRequest(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  )!;
  bridge.disableGroupChannelBinding(
    'alice',
    f.input.accountId,
    f.input.sourceJid,
  );
  complete(request);
  service.sweep();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(f.send.mock.calls).toHaveLength(1);
});
test('a forged approval ID cannot grant tools or start another native task', async () => {
  const f = fixture(),
    service = f.make();
  await service.handleInbound(
    'alice',
    f.input.accountId,
    f.message('/approve ' + randomUUID() + ' abcdef123456'),
  );
  expect(f.submit).not.toHaveBeenCalled();
  expect((f.send.mock.calls as unknown as [string, string][])[0][1]).toContain(
    '不属于当前微信任务',
  );
});
