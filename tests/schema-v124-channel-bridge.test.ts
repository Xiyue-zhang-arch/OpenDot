import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';

// Reconstructed schema fixtures, not a claim that an archived binary was run:
// v124 adds only the two Group channel tables to the v123 snapshot. For the
// older local v108 branch, remove the incoming feature table families while
// retaining its already-existing bridge. Real archived-source acceptance is a
// separate check; these portable tests exercise data, backup and trigger safety.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opendot-v124-migration-'));
const store = path.join(root, 'db');
const filename = path.join(store, 'messages.db');
vi.mock('../src/config.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DATA_DIR: root,
  STORE_DIR: store,
  GROUPS_DIR: path.join(root, 'groups'),
}));
vi.mock('../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const db = await import('../src/db.js');
const homes =
  await import('../src/personal-agent/computer-resources/home-store.js');
const results = await import('../src/personal-agent/results/store.js');
const bridge = await import('../src/bot-groups/channel-bridge-store.js');
const owner = 'migration-owner';
const workspace = 'web:migration-owner';
const now = '2026-12-01T00:00:00.000Z';
let profile = '';
let homeSession = '';
let durableSession = '';

beforeEach(() => {
  db.closeDatabase();
  for (const suffix of ['', '-wal', '-shm'])
    fs.rmSync(filename + suffix, { force: true });
  db.initDatabase();
  db.createUser({
    id: owner,
    username: owner,
    display_name: 'Migration fixture',
    password_hash: 'synthetic',
    role: 'admin',
    status: 'active',
    must_change_password: false,
    created_at: now,
    updated_at: now,
  });
  db.setRegisteredGroup(workspace, {
    name: 'Migration fixture',
    folder: owner,
    created_by: owner,
    executionMode: 'container',
    added_at: now,
  });
  profile = db.getOrCreateDefaultAgentProfile(owner).id;
  db.assignWorkspaceAgentProfile(owner, profile);
  homeSession = randomUUID();
  durableSession = randomUUID();
  for (const [id, kind] of [
    [homeSession, 'pi-coding-agent'],
    [durableSession, 'pi-durable'],
  ] as const) {
    db.createAgent(
      {
        id,
        chat_jid: workspace,
        group_folder: owner,
        name: 'Synthetic Session',
        kind: 'conversation',
        prompt: '',
        status: 'idle',
        created_by: owner,
        created_at: now,
        completed_at: null,
        result_summary: null,
        last_im_jid: null,
        spawned_from_jid: null,
      },
      { kind, providerId: 'synthetic', configFingerprint: 'f'.repeat(64) },
    );
  }
});
afterAll(() => {
  db.closeDatabase();
  fs.rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 50,
  });
});

function version(connection: Database.Database) {
  return (
    connection
      .prepare("SELECT value FROM router_state WHERE key='schema_version'")
      .get() as { value: string }
  ).value;
}
function tables(connection: Database.Database) {
  return (
    connection
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all() as { name: string }[]
  ).map((row) => row.name);
}
function snapshot(connection: Database.Database, names: string[]) {
  return Object.fromEntries(
    names.map((name) => [
      name,
      connection
        .prepare(`SELECT * FROM "${name}"`)
        .all()
        .map((row) => JSON.stringify(row))
        .sort(),
    ]),
  );
}
function backups(from: number) {
  return fs
    .readdirSync(path.join(store, 'migration-backups'))
    .filter((name) => name.startsWith(`messages-v${from}-to-v124-`));
}
function read(connection: Database.Database, action: () => void) {
  try {
    action();
  } finally {
    connection.close();
  }
}

test('reconstructed v123 preserves Home ciphertext, execution fences, routines, collaboration, results and notifications when adding the bridge', () => {
  expect(db.CURRENT_SCHEMA_VERSION).toBe(124);
  const home = homes.createComputerHome(homeSession, owner, randomUUID(), true);
  homes.checkpointComputerHome(homeSession, owner, home.id, 0, randomUUID(), [
    {
      path: 'fixture.txt',
      data: Buffer.from('synthetic-v123-private-checkpoint'),
    },
  ]);
  db.createTask({
    id: 'synthetic-task',
    group_folder: owner,
    chat_jid: workspace,
    prompt: 'Synthetic routine',
    script_command: null,
    schedule_type: 'cron',
    schedule_value: '0 9 * * *',
    schedule_timezone: 'Asia/Shanghai',
    context_mode: 'isolated',
    execution_type: 'agent',
    next_run: '2027-01-01T01:00:00.000Z',
    status: 'paused',
    created_at: now,
  });
  const artifact = randomUUID();
  const source = {
    artifactId: artifact,
    ownerId: owner,
    workspaceJid: workspace,
    sessionId: durableSession,
    goalId: 'synthetic-goal',
    taskId: 'synthetic-task',
    runId: 'synthetic-run',
  };
  const connection = new Database(filename);
  try {
    // Synthetic persisted receipts: migration must retain them byte-for-byte;
    // these inserts do not establish native execution or approval provenance.
    connection
      .prepare(
        `INSERT INTO computer_home_executions
      (home_id,owner_id,dot_id,workspace_jid,session_id,request_id,config_fingerprint,state,created_at)
      VALUES(?,?,?,?,?,?,?,'active',?)`,
      )
      .run(
        home.id,
        owner,
        profile,
        workspace,
        homeSession,
        randomUUID(),
        'f'.repeat(64),
        1,
      );
    connection
      .prepare(
        `INSERT INTO computer_home_stop_receipts
      (id,home_id,session_id,trigger,state,operation_id,reason,created_at)
      VALUES(?,?,?,'recover','uncertain',?,'synthetic lost receipt',?)`,
      )
      .run(randomUUID(), home.id, homeSession, 'synthetic-operation', 2);
    connection
      .prepare(
        `INSERT INTO routine_confirmation_receipts
      (owner_user_id,request_id,preview_id,preview_digest,goal_id,task_id,created_at)
      VALUES(?,?,?,?,?,?,?)`,
      )
      .run(
        owner,
        'routine-request',
        'a'.repeat(32),
        'b'.repeat(64),
        source.goalId,
        source.taskId,
        now,
      );
    connection
      .prepare(
        `INSERT INTO collaboration_threads
      (thread_id,root_session_id,parent_session_id,owner_user_id,workspace_jid,profile_id,depth,status,created_at)
      VALUES(?,?,NULL,?,?,?,0,'ready',?)`,
      )
      .run(durableSession, durableSession, owner, workspace, profile, now);
    connection
      .prepare(
        "INSERT INTO collaboration_tree_controls(root_session_id,state,epoch) VALUES(?,'stopped',3)",
      )
      .run(durableSession);
    connection
      .prepare(
        `INSERT INTO product_approvals
      (id,session_id,owner_user_id,tool_task_id,operation,content,parameters_digest,content_digest,state,created_at)
      VALUES(?,?,?,1,'create_private_artifact','synthetic report',?,?,'completed',?)`,
      )
      .run(
        artifact,
        durableSession,
        owner,
        'a'.repeat(64),
        'b'.repeat(64),
        now,
      );
    connection
      .prepare(
        `INSERT INTO important_notifications
      (id,owner_id,workspace_jid,task_id,dot_id,kind,created_at,seen_at)
      VALUES('migration-notification',?,?,?,?,'task_failed',?,?)`,
      )
      .run(owner, workspace, source.taskId, profile, now, now);
    connection
      .prepare(
        `INSERT INTO important_notification_mutes
      (owner_id,scope_kind,scope_id,created_at) VALUES(?,'task',?,?)`,
      )
      .run(owner, source.taskId, now);
    connection
      .prepare(
        `INSERT INTO smart_home_providers
      (id,owner_user_id,name,provider_type,config_json,created_at,updated_at)
      VALUES('synthetic-provider',?,'Migration fixture','mock','{}',?,?)`,
      )
      .run(owner, now, now);
  } finally {
    connection.close();
  }
  const document = {
    version: 1 as const,
    title: 'Synthetic report',
    audience: 'private' as const,
    components: [{ type: 'text' as const, text: 'v123 evidence' }],
  };
  results.writeResult({
    source,
    expectedRevision: 0,
    requestId: 'result-request',
    document,
    authorize: () => {},
  });
  db.closeDatabase();
  const old = new Database(filename);
  let before: ReturnType<typeof snapshot>;
  let protectedTables: string[];
  try {
    old.exec(`DROP TABLE bot_group_channel_requests; DROP TABLE bot_group_channel_bindings;
      UPDATE router_state SET value='123' WHERE key='schema_version'`);
    expect(tables(old)).not.toContain('bot_group_channel_bindings');
    protectedTables = tables(old).filter((name) =>
      /^(scheduled_tasks$|product_approvals$|computer_home_|computer_homes$|routine_|collaboration_|structured_result_|important_notification|smart_home_)/.test(
        name,
      ),
    );
    before = snapshot(old, protectedTables);
    expect(before.computer_home_stop_receipts as string[]).toHaveLength(1);
    expect(before.important_notifications as string[]).toHaveLength(1);
    expect(before.smart_home_providers as string[]).toHaveLength(1);
    expect(old.pragma('foreign_key_check')).toEqual([]);
  } finally {
    old.close();
  }
  db.initDatabase();
  expect(
    homes.readComputerHomeCheckpoint(homeSession, owner, home.id, 1).files,
  ).toEqual([
    {
      path: 'fixture.txt',
      data: Buffer.from('synthetic-v123-private-checkpoint'),
    },
  ]);
  expect(results.readResult(source)?.document).toEqual(document);
  db.closeDatabase();
  const current = new Database(filename);
  read(current, () => {
    expect(version(current)).toBe('124');
    expect(snapshot(current, protectedTables)).toEqual(before);
    expect(
      current
        .prepare('SELECT count(*) AS n FROM bot_group_channel_requests')
        .get(),
    ).toEqual({ n: 0 });
    expect(current.pragma('foreign_key_check')).toEqual([]);
    expect(() =>
      current
        .prepare("UPDATE computer_home_stop_receipts SET reason='rewritten'")
        .run(),
    ).toThrow(/immutable/i);
  });
  expect(backups(123)).toHaveLength(1);
  const backup = new Database(
    path.join(store, 'migration-backups', backups(123)[0]),
    { readonly: true },
  );
  read(backup, () => {
    expect(version(backup)).toBe('123');
    expect(snapshot(backup, protectedTables)).toEqual(before);
    expect(tables(backup)).not.toContain('bot_group_channel_bindings');
    expect(backup.pragma('quick_check', { simple: true })).toBe('ok');
  });
  db.initDatabase();
  db.closeDatabase();
  expect(backups(123)).toHaveLength(1);
  const reopened = new Database(filename, { readonly: true });
  read(reopened, () =>
    expect(snapshot(reopened, protectedTables)).toEqual(before),
  );
});

test('reconstructed local v108 keeps existing bridge requests and immutable receipts while adding incoming feature schemas', () => {
  const group = randomUUID(),
    message = randomUUID(),
    run = randomUUID();
  const binding = randomUUID(),
    request = 'synthetic-bridge-request';
  const old = new Database(filename);
  try {
    old
      .prepare(
        `INSERT INTO bot_groups
      (id,owner_user_id,workspace_jid,name,state,created_at,updated_at)
      VALUES(?,?,?,'Synthetic group','active',?,?)`,
      )
      .run(group, owner, workspace, now, now);
    old
      .prepare(
        `INSERT INTO bot_group_messages
      (id,group_id,seq,kind,author_kind,author_id,author_name,content,mentions,source,created_at)
      VALUES(?,?,1,'user_message','user',?,'Owner','Synthetic task','[]','{}',?)`,
      )
      .run(message, group, owner, now);
    old
      .prepare(
        `INSERT INTO bot_group_discussions
      (id,group_id,owner_user_id,root_message_id,coordinator_profile_id,participant_profile_ids,status,phase,
       max_turns,max_turns_per_dot,max_model_attempts,created_at,updated_at,deadline_at)
      VALUES(?,?,?,?,?,'[]','failed','coordinator',6,2,12,?,?,?)`,
      )
      .run(run, group, owner, message, profile, now, now, 1);
    old
      .prepare(
        `INSERT INTO bot_group_channel_bindings
      (id,owner_user_id,channel_account_id,source_jid,group_id,profile_id,workspace_jid,enabled,revision,created_at,updated_at)
      VALUES(?,?,'synthetic-account','wechat:synthetic-peer',?,?,?,1,1,?,?)`,
      )
      .run(binding, owner, group, profile, workspace, now, now);
    old
      .prepare(
        `INSERT INTO bot_group_channel_requests
      (id,binding_id,binding_revision,owner_user_id,channel_account_id,source_jid,external_message_id,payload_digest,
       content,sender_name,group_id,profile_id,workspace_jid,root_message_id,run_id,turn_run_id,receipt,state,created_at,settled_at)
      VALUES(?,?,1,?,'synthetic-account','wechat:synthetic-peer','original-provider-id',?,
       'Synthetic task','Owner',?,?,?,?,?,'original-turn',?,'settled',?,?)`,
      )
      .run(
        request,
        binding,
        owner,
        'd'.repeat(64),
        group,
        profile,
        workspace,
        message,
        run,
        JSON.stringify({
          request_id: request,
          message_id: message,
          run_id: run,
        }),
        now,
        now,
      );
  } finally {
    old.close();
  }
  db.closeDatabase();
  const legacy = new Database(filename);
  const keep = [
    'bot_group_channel_bindings',
    'bot_group_channel_requests',
    'bot_group_messages',
    'bot_group_discussions',
  ];
  let before: ReturnType<typeof snapshot>;
  try {
    before = snapshot(legacy, keep);
    // Reconstruct absent incoming table families, not merely a changed version.
    const absent = tables(legacy).filter(
      (name) =>
        /^(smart_home_|collaboration_|routine_|structured_result_|important_notification|computer_home|computer_screen_|computer_task_)/.test(
          name,
        ) && name !== 'computer_task_allowances',
    );
    legacy.pragma('foreign_keys = OFF');
    const triggers = legacy
      .prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'")
      .all() as { name: string; sql: string }[];
    for (const trigger of triggers)
      if (absent.some((name) => new RegExp(`\\b${name}\\b`).test(trigger.sql)))
        legacy.exec(`DROP TRIGGER "${trigger.name}"`);
    for (const name of absent) legacy.exec(`DROP TABLE "${name}"`);
    legacy.exec(
      "ALTER TABLE scheduled_tasks DROP COLUMN schedule_timezone; UPDATE router_state SET value='108' WHERE key='schema_version'",
    );
    expect(tables(legacy)).toContain('bot_group_channel_requests');
    expect(tables(legacy)).not.toContain('computer_homes');
    expect(tables(legacy)).not.toContain('smart_home_providers');
    expect(legacy.pragma('foreign_key_check')).toEqual([]);
  } finally {
    legacy.close();
  }
  db.initDatabase();
  expect(bridge.getGroupChannelRequest(request)).toMatchObject({
    id: request,
    run_id: run,
    turn_run_id: 'original-turn',
    state: 'settled',
    external_message_id: 'original-provider-id',
    payload_digest: 'd'.repeat(64),
  });
  db.closeDatabase();
  const current = new Database(filename);
  read(current, () => {
    expect(version(current)).toBe('124');
    expect(snapshot(current, keep)).toEqual(before);
    for (const name of [
      'computer_homes',
      'computer_home_executions',
      'collaboration_threads',
      'routine_confirmation_receipts',
      'structured_result_heads',
      'important_notifications',
      'smart_home_providers',
    ]) {
      expect(tables(current)).toContain(name);
      expect(
        current.prepare(`SELECT count(*) AS n FROM "${name}"`).get(),
      ).toEqual({ n: 0 });
    }
    expect(current.pragma('foreign_key_check')).toEqual([]);
    expect(() =>
      current
        .prepare(
          "UPDATE bot_group_channel_requests SET payload_digest='changed'",
        )
        .run(),
    ).toThrow();
  });
  expect(backups(108)).toHaveLength(1);
  const backup = new Database(
    path.join(store, 'migration-backups', backups(108)[0]),
    { readonly: true },
  );
  read(backup, () => {
    expect(version(backup)).toBe('108');
    expect(snapshot(backup, keep)).toEqual(before);
    expect(tables(backup)).not.toContain('computer_homes');
  });
  db.initDatabase();
  db.closeDatabase();
  expect(backups(108)).toHaveLength(1);
  const reopened = new Database(filename, { readonly: true });
  read(reopened, () => expect(snapshot(reopened, keep)).toEqual(before));
});
