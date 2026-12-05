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

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opendot-channel-group-'));
vi.mock('../src/config.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DATA_DIR: root,
  STORE_DIR: path.join(root, 'db'),
  GROUPS_DIR: path.join(root, 'groups'),
}));
const db = await import('../src/db.js');
const groups = await import('../src/bot-groups/store.js');
const handoffs = await import('../src/bot-groups/handoff-store.js');
const discussion = await import('../src/bot-groups/discussion-store.js');
const bridge = await import('../src/bot-groups/channel-bridge-store.js');
const reliability = await import('../src/channel-reliability-store.js');
let profileId = '';
const file = path.join(root, 'db/messages.db');
function raw() {
  return new Database(file);
}
beforeAll(() => {
  db.initDatabase();
  const now = new Date().toISOString();
  for (const id of ['alice', 'bob'])
    db.createUser({
      id,
      username: id,
      display_name: id,
      password_hash: 'fixture',
      role: 'admin',
      status: 'active',
      must_change_password: false,
      created_at: now,
      updated_at: now,
    });
  profileId = db.getOrCreateDefaultAgentProfile('alice').id;
  db.setRegisteredGroup('web:alice', {
    name: 'Paper',
    folder: 'alice',
    created_by: 'alice',
    executionMode: 'host',
    added_at: now,
    is_home: false,
  });
  db.assignWorkspaceAgentProfile('alice', profileId);
});
beforeEach(() => {
  vi.stubEnv('MINICLAW_BOT_GROUPS', 'true');
  vi.stubEnv('MINICLAW_BOT_HANDOFFS', 'true');
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => {
  if (db.isDatabaseInitialized()) db.closeDatabase();
  fs.rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const now = new Date().toISOString();
  const account = db.createChannelAccount({
    owner_user_id: 'alice',
    provider: 'wechat',
    name: randomUUID(),
    secret_ref: 'synthetic:' + randomUUID(),
    enabled: true,
    auth_status: 'authorized',
    default_agent_profile_id: profileId,
    default_workspace_jid: 'web:alice',
  });
  const sourceJid = `wechat:peer-${randomUUID()}#account:${account.id}`;
  db.setRegisteredGroup(sourceJid, {
    name: 'Paired peer',
    folder: 'alice',
    created_by: 'alice',
    channel_account_id: account.id,
    target_main_jid: 'web:alice',
    added_at: now,
  });
  const connection = raw();
  connection
    .prepare(
      `INSERT INTO agent_channel_mounts(channel_jid,channel_account_id,agent_profile_id,owner_user_id,channel_type,workspace_jid,workspace_folder,created_at,updated_at) VALUES(?,?,?,'alice','wechat','web:alice','alice',?,?) ON CONFLICT(channel_jid) DO UPDATE SET agent_profile_id=excluded.agent_profile_id,owner_user_id=excluded.owner_user_id,channel_account_id=excluded.channel_account_id,workspace_jid=excluded.workspace_jid`,
    )
    .run(sourceJid, account.id, profileId, now, now);
  connection.close();
  const groupId = groups.createBotGroup('alice', randomUUID(), {
    workspace_jid: 'web:alice',
    name: 'Paper team',
  }).group_id;
  let snapshot = groups.getBotGroupSnapshot('alice', groupId);
  const member = snapshot.members.find((m) => m.kind === 'bot')!;
  groups.patchBotGroupMember('alice', groupId, member.id, randomUUID(), {
    scope_workspace_jid: 'web:alice',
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
        (m) => m.id === member.id,
      )!.revision,
      runtime_kind: 'node-durable',
      tool_capabilities: [],
      max_model_attempts: 4,
    },
    () => ({ configFingerprint: 'f'.repeat(64), providerId: 'synthetic' }),
  );
  snapshot = groups.getBotGroupSnapshot('alice', groupId);
  discussion.configureDiscussion('alice', groupId, randomUUID(), {
    enabled: true,
    coordinator_profile_id: profileId,
    participant_profile_ids: [profileId],
    policy: 'coordinator-v1',
    max_model_attempts: 8,
    expected_revision: snapshot.revision,
  });
  const input = {
    ownerId: 'alice',
    accountId: account.id,
    sourceJid,
    groupId,
    profileId,
  };
  return { input, groupId, member, sourceJid, accountId: account.id };
}
function submit(groupId: string, requestId: string, content: string) {
  return groups.postBotGroupMessage('alice', groupId, requestId, {
    content,
    mentions: [],
  });
}
function request(
  input: ReturnType<typeof fixture>['input'],
  externalMessageId = randomUUID(),
  content = 'List the paper folder and draft a reading plan.',
) {
  return {
    ownerId: input.ownerId,
    accountId: input.accountId,
    sourceJid: input.sourceJid,
    externalMessageId,
    content,
    senderName: 'Owner',
  };
}

test('binding is owner/account/paired-peer scoped and identical configuration does not fence pending work', () => {
  const { input } = fixture();
  const binding = bridge.setGroupChannelBinding(input);
  expect(binding).toMatchObject({
    enabled: true,
    revision: 1,
    workspace_jid: 'web:alice',
    profile_id: profileId,
  });
  expect(bridge.setGroupChannelBinding(input)).toEqual(binding);
  expect(
    bridge.getGroupChannelBinding('bob', input.accountId, input.sourceJid),
  ).toBeUndefined();
  expect(() =>
    bridge.setGroupChannelBinding({ ...input, ownerId: 'bob' }),
  ).toThrow('BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE');
  expect(() =>
    bridge.setGroupChannelBinding({ ...input, accountId: randomUUID() }),
  ).toThrow('BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE');
  expect(() =>
    bridge.setGroupChannelBinding({
      ...input,
      sourceJid: `wechat:unpaired#account:${input.accountId}`,
    }),
  ).toThrow('BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE');
  expect(bridge.listGroupChannelBindings('alice', input.groupId)).toEqual([
    binding,
  ]);
  expect(bridge.listGroupChannelBindings('bob', input.groupId)).toEqual([]);
  expect(() => bridge.assertGroupChannelBinding(binding)).not.toThrow();
});

test('one original message creates one Group root, native run and channel turn across duplicate delivery and database reopen', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const payload = request(input);
  const callback = vi.fn(submit);
  const first = bridge.admitGroupChannelRequest(payload, callback);
  const replay = bridge.admitGroupChannelRequest(payload, callback);
  expect(first.created).toBe(true);
  expect(replay.created).toBe(false);
  expect(replay.request).toEqual(first.request);
  expect(replay.receipt.replayed).toBe(true);
  expect(callback).toHaveBeenCalledTimes(1);
  expect(first.request.run_id).toBe(
    groups.getBotGroupSnapshot('alice', groupId).discussion!.run!.id,
  );
  expect(
    reliability.getChannelTurnRun(first.request.turn_run_id),
  ).toMatchObject({
    provider: 'wechat',
    accountId: input.accountId,
    sourceJid: input.sourceJid,
    correlationId: first.request.run_id,
  });
  db.closeDatabase();
  db.initDatabase();
  const recovered = bridge.admitGroupChannelRequest(payload, callback);
  expect(recovered.request).toEqual(first.request);
  expect(callback).toHaveBeenCalledTimes(1);
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    1,
  );
  expect(
    bridge.getLatestGroupChannelRequest(
      'alice',
      input.accountId,
      input.sourceJid,
    )?.id,
  ).toBe(first.request.id);
});

test('intentional repeat text uses a new external message identity while interjections remain associated with the original running discussion', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const first = bridge.admitGroupChannelRequest(request(input), submit);
  const second = bridge.admitGroupChannelRequest(request(input), submit);
  expect(second.request.id).not.toBe(first.request.id);
  expect(second.request.root_message_id).not.toBe(
    first.request.root_message_id,
  );
  expect(second.request.turn_run_id).not.toBe(first.request.turn_run_id);
  expect(second.request.run_id).toBe(first.request.run_id);
  expect(
    bridge.getLatestGroupChannelRequest(
      'alice',
      input.accountId,
      input.sourceJid,
    )?.id,
  ).toBe(second.request.id);
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    2,
  );
});

test('same external message identity with a different body cannot replace, replay or start another task', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const payload = request(input);
  const first = bridge.admitGroupChannelRequest(payload, submit);
  const callback = vi.fn(submit);
  expect(() =>
    bridge.admitGroupChannelRequest(
      { ...payload, content: 'A different task.' },
      callback,
    ),
  ).toThrow('BOT_GROUP_CHANNEL_REQUEST_CONFLICT');
  expect(callback).not.toHaveBeenCalled();
  expect(bridge.getGroupChannelRequest(first.request.id)?.content).toBe(
    payload.content,
  );
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    1,
  );
});

test('a failed handover rolls back its canonical message, receipt and bridge request', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const payload = request(input);
  const count = groups.getBotGroupSnapshot('alice', groupId).group
    .message_count;
  expect(() =>
    bridge.admitGroupChannelRequest(payload, (id, key, content) => {
      submit(id, key, content);
      throw new Error('Fixture process fault before association');
    }),
  ).toThrow('Fixture process fault');
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    count,
  );
  expect(
    bridge.getLatestGroupChannelRequest(
      'alice',
      input.accountId,
      input.sourceJid,
    ),
  ).toBeUndefined();
  expect(bridge.admitGroupChannelRequest(payload, submit).created).toBe(true);
});

test('a message that did not start or join an actual discussion is rolled back instead of silently falling back to Handoff', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  expect(() =>
    bridge.admitGroupChannelRequest(request(input), (id, key, content) =>
      groups.postBotGroupMessage('alice', id, key, {
        content,
        dispatch: false,
      }),
    ),
  ).toThrow('BOT_GROUP_CHANNEL_DISCUSSION_REQUIRED');
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    0,
  );
  expect(
    bridge.getLatestGroupChannelRequest(
      'alice',
      input.accountId,
      input.sourceJid,
    ),
  ).toBeUndefined();
});

test('disabled binding and revoked pairing fence new work and result delivery while preserving original history', () => {
  const { input, groupId } = fixture();
  const binding = bridge.setGroupChannelBinding(input);
  const admitted = bridge.admitGroupChannelRequest(request(input), submit);
  const disabled = bridge.disableGroupChannelBinding(
    'alice',
    input.accountId,
    input.sourceJid,
  )!;
  expect(disabled).toMatchObject({ enabled: false, revision: 2 });
  expect(() => bridge.assertGroupChannelBinding(binding)).toThrow(
    'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE',
  );
  expect(() => bridge.assertGroupChannelRequest(admitted.request)).toThrow(
    'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE',
  );
  expect(() => bridge.admitGroupChannelRequest(request(input), submit)).toThrow(
    'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE',
  );
  expect(bridge.getGroupChannelRequest(admitted.request.id)).toEqual(
    admitted.request,
  );
  const reenabled = bridge.setGroupChannelBinding(input);
  expect(reenabled.revision).toBe(3);
  const live = bridge.admitGroupChannelRequest(request(input), submit);
  const connection = raw();
  connection
    .prepare('DELETE FROM registered_groups WHERE jid=?')
    .run(input.sourceJid);
  connection.close();
  expect(() => bridge.assertGroupChannelRequest(live.request)).toThrow(
    'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE',
  );
  expect(bridge.getGroupChannelRequest(live.request.id)).toBeDefined();
  expect(groups.getBotGroupSnapshot('alice', groupId).group.message_count).toBe(
    2,
  );
});

test.each(['account', 'member', 'workspace', 'profile', 'discussion'] as const)(
  'current %s revocation is rechecked before request admission and delivery',
  (kind) => {
    const { input, member } = fixture();
    const binding = bridge.setGroupChannelBinding(input);
    const connection = raw();
    try {
      if (kind === 'account')
        connection
          .prepare('UPDATE channel_accounts SET enabled=0 WHERE id=?')
          .run(input.accountId);
      if (kind === 'member')
        connection
          .prepare(
            "UPDATE bot_group_members SET state='disabled',revision=revision+1 WHERE id=?",
          )
          .run(member.id);
      if (kind === 'workspace')
        connection
          .prepare(
            "UPDATE agent_channel_mounts SET workspace_jid='web:other' WHERE channel_jid=?",
          )
          .run(input.sourceJid);
      if (kind === 'profile')
        connection
          .prepare("UPDATE agent_profiles SET status='disabled' WHERE id=?")
          .run(profileId);
      if (kind === 'discussion')
        connection
          .prepare(
            'UPDATE bot_group_discussion_settings SET enabled=0 WHERE group_id=?',
          )
          .run(input.groupId);
      expect(() => bridge.assertGroupChannelBinding(binding)).toThrow(
        kind === 'discussion'
          ? 'BOT_GROUP_CHANNEL_DISCUSSION_REQUIRED'
          : 'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE',
      );
      expect(() =>
        bridge.admitGroupChannelRequest(request(input), submit),
      ).toThrow();
    } finally {
      if (kind === 'profile')
        connection
          .prepare("UPDATE agent_profiles SET status='active' WHERE id=?")
          .run(profileId);
      connection.close();
    }
  },
);

test('settlement is idempotent and does not delete the original request or permit rewriting its identity', () => {
  const { input } = fixture();
  bridge.setGroupChannelBinding(input);
  const admitted = bridge.admitGroupChannelRequest(
    request(input),
    submit,
  ).request;
  expect(
    bridge
      .listPendingGroupChannelRequests()
      .some((row) => row.id === admitted.id),
  ).toBe(true);
  expect(bridge.settleGroupChannelRequest(admitted.id)).toBe(true);
  expect(bridge.settleGroupChannelRequest(admitted.id)).toBe(false);
  expect(
    bridge
      .listPendingGroupChannelRequests()
      .some((row) => row.id === admitted.id),
  ).toBe(false);
  expect(
    bridge.getLatestGroupChannelRequest(
      'alice',
      input.accountId,
      input.sourceJid,
    ),
  ).toMatchObject({
    id: admitted.id,
    state: 'settled',
    settled_at: expect.any(String),
  });
  const connection = raw();
  try {
    expect(() =>
      connection
        .prepare('UPDATE bot_group_channel_requests SET content=? WHERE id=?')
        .run('Forged', admitted.id),
    ).toThrow(/Group channel request (?:identity is immutable|is settled)/);
  } finally {
    connection.close();
  }
});

test('disabled and rebound requests cannot occupy the bounded pending scan ahead of new work', () => {
  for (const pending of bridge.listPendingGroupChannelRequests(500)) {
    bridge.settleGroupChannelRequest(pending.id);
  }
  const { input } = fixture();
  bridge.setGroupChannelBinding(input);
  const first = bridge.admitGroupChannelRequest(request(input), submit).request;
  bridge.disableGroupChannelBinding('alice', input.accountId, input.sourceJid);
  expect(bridge.listPendingGroupChannelRequests(1)).toEqual([]);
  bridge.setGroupChannelBinding(input);
  const second = bridge.admitGroupChannelRequest(
    request(input),
    submit,
  ).request;
  expect(
    bridge.listPendingGroupChannelRequests(1).map((row) => row.id),
  ).toEqual([second.id]);
  expect(bridge.getGroupChannelRequest(first.id)).toMatchObject({
    state: 'pending',
  });
});

test('result projection includes older public replies for the exact group and Run beyond the foreground snapshot page', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const admitted = bridge.admitGroupChannelRequest(
    request(input),
    submit,
  ).request;
  const connection = raw();
  function reply(runId: string, content: string) {
    const id = randomUUID(),
      now = new Date().toISOString();
    connection
      .prepare(
        'UPDATE bot_groups SET revision=revision+1,last_seq=last_seq+1,message_count=message_count+1,updated_at=? WHERE id=?',
      )
      .run(now, groupId);
    const { last_seq } = connection
      .prepare('SELECT last_seq FROM bot_groups WHERE id=?')
      .get(groupId) as { last_seq: number };
    connection
      .prepare(
        `INSERT INTO bot_group_messages(id,group_id,seq,kind,author_kind,author_id,author_name,content,mentions,source,created_at) VALUES(?,?,?,'system_event','bot',?,'Paper Dot',?,'[]',?,?)`,
      )
      .run(
        id,
        groupId,
        last_seq,
        profileId,
        content,
        JSON.stringify({ kind: 'group_discussion_reply', run_id: runId }),
        now,
      );
    return id;
  }
  try {
    const wanted = reply(admitted.run_id, 'EARLY_CANONICAL_RESULT');
    reply('different-run', 'OTHER_TASK_MUST_NOT_LEAK');
    for (let index = 0; index < 60; index++)
      groups.appendBotGroupSystemEvent(
        groupId,
        'alice',
        'Status ' + index,
        'verification_status',
      );
    expect(
      groups
        .getBotGroupSnapshot('alice', groupId)
        .messages.some((message) => message.id === wanted),
    ).toBe(false);
    expect(bridge.getGroupChannelRunMessages(admitted)).toEqual([
      expect.objectContaining({
        id: wanted,
        content: 'EARLY_CANONICAL_RESULT',
        source: { kind: 'group_discussion_reply', run_id: admitted.run_id },
        mentions: [],
      }),
    ]);
  } finally {
    connection.close();
  }
});

test('turning off new admission preserves historical receipts without starting another request', () => {
  const { input } = fixture();
  bridge.setGroupChannelBinding(input);
  const payload = request(input);
  const first = bridge.admitGroupChannelRequest(payload, submit);
  vi.stubEnv('MINICLAW_BOT_HANDOFFS', 'false');
  expect(bridge.admitGroupChannelRequest(payload, submit).request.id).toBe(
    first.request.id,
  );
  expect(() => bridge.admitGroupChannelRequest(request(input), submit)).toThrow(
    'BOT_GROUP_ADMISSION_DISABLED',
  );
});

test('v107 upgrade backs up existing canonical messages, creates empty bridge tables and refuses downgrade', () => {
  const { input, groupId } = fixture();
  bridge.setGroupChannelBinding(input);
  const admitted = bridge.admitGroupChannelRequest(
    request(input),
    submit,
  ).request;
  const canonical = groups
    .getBotGroupSnapshot('alice', groupId)
    .messages.map(({ id, seq, content }) => ({ id, seq, content }));
  db.closeDatabase();
  const legacy = raw();
  legacy.exec(
    "DROP TABLE bot_group_channel_requests; DROP TABLE bot_group_channel_bindings; UPDATE router_state SET value='107' WHERE key='schema_version'",
  );
  legacy.close();
  db.initDatabase();
  expect(bridge.listGroupChannelBindings('alice')).toEqual([]);
  expect(bridge.listPendingGroupChannelRequests()).toEqual([]);
  expect(
    groups
      .getBotGroupSnapshot('alice', groupId)
      .messages.map(({ id, seq, content }) => ({ id, seq, content })),
  ).toEqual(canonical);
  const backups = fs
    .readdirSync(path.join(root, 'db/migration-backups'))
    .filter((name) =>
      name.startsWith(`messages-v107-to-v${db.CURRENT_SCHEMA_VERSION}-`),
    );
  expect(backups).toHaveLength(1);
  const backupFile = path.join(root, 'db/migration-backups', backups[0]);
  if (process.platform !== 'win32')
    expect(fs.statSync(backupFile).mode & 0o777).toBe(0o600);
  const backup = new Database(backupFile, { readonly: true });
  try {
    expect(backup.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(
      backup
        .prepare(
          "SELECT name FROM sqlite_master WHERE name='bot_group_channel_bindings'",
        )
        .get(),
    ).toBeUndefined();
    expect(
      backup
        .prepare('SELECT id FROM bot_group_messages WHERE id=?')
        .get(admitted.root_message_id),
    ).toEqual({ id: admitted.root_message_id });
  } finally {
    backup.close();
  }
  db.closeDatabase();
  const future = raw();
  future
    .prepare("UPDATE router_state SET value=? WHERE key='schema_version'")
    .run(String(db.CURRENT_SCHEMA_VERSION + 1));
  future.close();
  expect(() => db.initDatabase()).toThrow('newer than supported');
});
