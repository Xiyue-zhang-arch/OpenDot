import { createHash } from 'node:crypto';
import { z } from 'zod';
import { parseChannelAddress } from '../channel-address.js';
import { createChannelTurnRun } from '../channel-reliability-store.js';
import { canExecuteOnHost } from '../host-execution-policy.js';
import {
  BotGroupError,
  type GroupDatabase,
  type GroupReceipt,
  type BotGroupMessage,
} from './protocol.js';

let database: GroupDatabase | null = null;
export function bindChannelBridgeDatabase(value: GroupDatabase | null) {
  database = value;
}
function db() {
  if (!database) throw new Error('Group channel bridge database unavailable');
  return database;
}
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (code = 'BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE') =>
  new BotGroupError(code, 409);
const routeSchema = z.object({
  ownerId: z.string().min(1).max(128),
  accountId: z.string().min(1).max(128),
  sourceJid: z.string().min(1).max(1024),
});
const bindingSchema = routeSchema
  .extend({ groupId: z.uuid(), profileId: z.uuid() })
  .strict();

export type GroupChannelBinding = {
  id: string;
  owner_user_id: string;
  channel_account_id: string;
  source_jid: string;
  group_id: string;
  profile_id: string;
  workspace_jid: string;
  enabled: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
};
type StoredBinding = Omit<GroupChannelBinding, 'enabled'> & { enabled: number };
function decodeBinding(
  value: StoredBinding | undefined,
): GroupChannelBinding | undefined {
  return value ? { ...value, enabled: !!value.enabled } : undefined;
}
export type GroupChannelRequest = {
  id: string;
  binding_id: string;
  binding_revision: number;
  owner_user_id: string;
  channel_account_id: string;
  source_jid: string;
  external_message_id: string;
  payload_digest: string;
  content: string;
  sender_name: string;
  group_id: string;
  profile_id: string;
  workspace_jid: string;
  root_message_id: string;
  run_id: string;
  turn_run_id: string;
  receipt: GroupReceipt;
  state: 'pending' | 'settled';
  created_at: string;
  settled_at: string | null;
};
type StoredRequest = Omit<GroupChannelRequest, 'receipt'> & { receipt: string };
function decodeRequest(
  value: StoredRequest | undefined,
): GroupChannelRequest | undefined {
  return value
    ? { ...value, receipt: JSON.parse(value.receipt) as GroupReceipt }
    : undefined;
}

/** All authority comes from current authenticated product records. A model or
 * inbound body cannot supply another owner, account, Workspace or participant. */
function validateTarget(input: z.infer<typeof bindingSchema>): string {
  const address = parseChannelAddress(input.sourceJid);
  if (
    !address ||
    address.provider !== 'wechat' ||
    address.threadId ||
    address.rootMessageId
  )
    throw fail();
  const account = db()
    .prepare(
      `SELECT id,owner_user_id,provider,enabled,auth_status,is_legacy_default FROM channel_accounts WHERE id=?`,
    )
    .get(input.accountId) as
    | {
        id: string;
        owner_user_id: string;
        provider: string;
        enabled: number;
        auth_status: string;
        is_legacy_default: number;
      }
    | undefined;
  if (
    !account ||
    account.owner_user_id !== input.ownerId ||
    account.provider !== 'wechat' ||
    !account.enabled ||
    account.auth_status !== 'authorized' ||
    (address.channelAccountId
      ? address.channelAccountId !== account.id
      : !account.is_legacy_default)
  )
    throw fail();
  const paired = db()
    .prepare(
      'SELECT created_by,channel_account_id FROM registered_groups WHERE jid=?',
    )
    .get(input.sourceJid) as
    | { created_by: string | null; channel_account_id: string | null }
    | undefined;
  if (
    !paired ||
    paired.created_by !== input.ownerId ||
    paired.channel_account_id !== input.accountId
  )
    throw fail();
  const owner = db()
    .prepare('SELECT id,role,status FROM users WHERE id=?')
    .get(input.ownerId) as
    | { id: string; role: 'admin' | 'member'; status: 'active' | 'disabled' }
    | undefined;
  if (!owner || owner.status !== 'active') throw fail();
  const group = db()
    .prepare(
      `SELECT g.owner_user_id,g.state FROM bot_groups g JOIN bot_group_members m ON m.group_id=g.id AND m.kind='user' AND m.subject_id=g.owner_user_id AND m.role='owner' AND m.state='active' WHERE g.id=?`,
    )
    .get(input.groupId) as { owner_user_id: string; state: string } | undefined;
  if (
    !group ||
    group.owner_user_id !== input.ownerId ||
    group.state !== 'active'
  )
    throw fail();
  const participant = db()
    .prepare(
      `SELECT m.scope_workspace_jid FROM bot_group_members m JOIN agent_profiles p ON p.id=m.subject_id AND p.owner_user_id=? AND p.status='active' WHERE m.group_id=? AND m.kind='bot' AND m.subject_id=? AND m.state='active'`,
    )
    .get(input.ownerId, input.groupId, input.profileId) as
    | { scope_workspace_jid: string | null }
    | undefined;
  const mount = db()
    .prepare(
      `SELECT workspace_jid FROM agent_channel_mounts WHERE channel_jid=? AND owner_user_id=? AND agent_profile_id=? AND channel_type='wechat' AND channel_account_id=?`,
    )
    .get(input.sourceJid, input.ownerId, input.profileId, input.accountId) as
    | { workspace_jid: string }
    | undefined;
  if (
    !participant?.scope_workspace_jid ||
    !mount ||
    mount.workspace_jid !== participant.scope_workspace_jid
  )
    throw fail();
  const workspace = db()
    .prepare(
      `SELECT r.execution_mode FROM registered_groups r JOIN workspaces w ON w.jid=r.jid AND w.folder=r.folder AND w.owner_user_id=r.created_by JOIN workspace_agent_profiles p ON p.group_folder=r.folder AND p.agent_profile_id=? WHERE r.jid=? AND r.created_by=? AND w.status='active'`,
    )
    .get(input.profileId, mount.workspace_jid, input.ownerId) as
    | { execution_mode: string }
    | undefined;
  if (
    !workspace ||
    (workspace.execution_mode === 'host' && !canExecuteOnHost(owner))
  )
    throw fail();
  const settings = db()
    .prepare(
      'SELECT enabled,coordinator_profile_id,participant_profile_ids FROM bot_group_discussion_settings WHERE group_id=?',
    )
    .get(input.groupId) as
    | {
        enabled: number;
        coordinator_profile_id: string;
        participant_profile_ids: string;
      }
    | undefined;
  if (
    !settings?.enabled ||
    (settings.coordinator_profile_id !== input.profileId &&
      !(JSON.parse(settings.participant_profile_ids) as string[]).includes(
        input.profileId,
      ))
  )
    throw fail('BOT_GROUP_CHANNEL_DISCUSSION_REQUIRED');
  return mount.workspace_jid;
}

export function getGroupChannelBinding(
  ownerId: string,
  accountId: string,
  sourceJid: string,
) {
  return decodeBinding(
    db()
      .prepare(
        'SELECT * FROM bot_group_channel_bindings WHERE owner_user_id=? AND channel_account_id=? AND source_jid=?',
      )
      .get(ownerId, accountId, sourceJid) as StoredBinding | undefined,
  );
}
export function listGroupChannelBindings(ownerId: string, groupId?: string) {
  return (
    db()
      .prepare(
        'SELECT * FROM bot_group_channel_bindings WHERE owner_user_id=? AND (? IS NULL OR group_id=?) ORDER BY created_at,id',
      )
      .all(ownerId, groupId ?? null, groupId ?? null) as StoredBinding[]
  ).map((value) => decodeBinding(value)!);
}
export function setGroupChannelBinding(raw: z.infer<typeof bindingSchema>) {
  const input = bindingSchema.parse(raw);
  return db().transaction(() => {
    const workspace = validateTarget(input);
    const previous = getGroupChannelBinding(
      input.ownerId,
      input.accountId,
      input.sourceJid,
    );
    if (
      previous?.enabled &&
      previous.group_id === input.groupId &&
      previous.profile_id === input.profileId &&
      previous.workspace_jid === workspace
    )
      return previous;
    const now = new Date().toISOString();
    db()
      .prepare(
        `INSERT INTO bot_group_channel_bindings(id,owner_user_id,channel_account_id,source_jid,group_id,profile_id,workspace_jid,enabled,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,1,?,?) ON CONFLICT(owner_user_id,channel_account_id,source_jid) DO UPDATE SET group_id=excluded.group_id,profile_id=excluded.profile_id,workspace_jid=excluded.workspace_jid,enabled=1,revision=bot_group_channel_bindings.revision+1,updated_at=excluded.updated_at`,
      )
      .run(
        'group-channel:' +
          hash([input.ownerId, input.accountId, input.sourceJid]),
        input.ownerId,
        input.accountId,
        input.sourceJid,
        input.groupId,
        input.profileId,
        workspace,
        now,
        now,
      );
    return getGroupChannelBinding(
      input.ownerId,
      input.accountId,
      input.sourceJid,
    )!;
  })();
}
export function disableGroupChannelBinding(
  ownerId: string,
  accountId: string,
  sourceJid: string,
) {
  db()
    .prepare(
      'UPDATE bot_group_channel_bindings SET enabled=0,revision=revision+1,updated_at=? WHERE owner_user_id=? AND channel_account_id=? AND source_jid=? AND enabled=1',
    )
    .run(new Date().toISOString(), ownerId, accountId, sourceJid);
  return getGroupChannelBinding(ownerId, accountId, sourceJid);
}
export function assertGroupChannelBinding(binding: GroupChannelBinding) {
  const current = getGroupChannelBinding(
    binding.owner_user_id,
    binding.channel_account_id,
    binding.source_jid,
  );
  if (
    !current?.enabled ||
    current.id !== binding.id ||
    current.revision !== binding.revision ||
    current.group_id !== binding.group_id ||
    current.profile_id !== binding.profile_id ||
    current.workspace_jid !== binding.workspace_jid
  )
    throw fail();
  const workspace = validateTarget({
    ownerId: current.owner_user_id,
    accountId: current.channel_account_id,
    sourceJid: current.source_jid,
    groupId: current.group_id,
    profileId: current.profile_id,
  });
  if (workspace !== current.workspace_jid) throw fail();
}
export function assertGroupChannelRequest(request: GroupChannelRequest) {
  const binding = getGroupChannelBinding(
    request.owner_user_id,
    request.channel_account_id,
    request.source_jid,
  );
  if (
    !binding ||
    binding.id !== request.binding_id ||
    binding.revision !== request.binding_revision ||
    binding.group_id !== request.group_id ||
    binding.profile_id !== request.profile_id ||
    binding.workspace_jid !== request.workspace_jid
  )
    throw fail();
  assertGroupChannelBinding(binding);
  return binding;
}
export function getGroupChannelRequest(id: string) {
  return decodeRequest(
    db()
      .prepare('SELECT * FROM bot_group_channel_requests WHERE id=?')
      .get(id) as StoredRequest | undefined,
  );
}
export function getLatestGroupChannelRequest(
  ownerId: string,
  accountId: string,
  sourceJid: string,
) {
  return decodeRequest(
    db()
      .prepare(
        'SELECT * FROM bot_group_channel_requests WHERE owner_user_id=? AND channel_account_id=? AND source_jid=? ORDER BY created_at DESC,rowid DESC LIMIT 1',
      )
      .get(ownerId, accountId, sourceJid) as StoredRequest | undefined,
  );
}
export function listPendingGroupChannelRequests(limit = 100) {
  const bounded = Math.min(500, Math.max(1, Math.trunc(limit) || 100));
  return (
    db()
      .prepare(
        `SELECT r.* FROM bot_group_channel_requests r
         JOIN bot_group_channel_bindings b ON b.id=r.binding_id
          AND b.enabled=1 AND b.revision=r.binding_revision
          AND b.group_id=r.group_id AND b.profile_id=r.profile_id
          AND b.workspace_jid=r.workspace_jid
         WHERE r.state='pending' ORDER BY r.created_at,r.id LIMIT ?`,
      )
      .all(bounded) as StoredRequest[]
  ).map((value) => decodeRequest(value)!);
}
/** Read all public replies for this exact native Run. A 50-message foreground
 * snapshot is a UI page, not a complete result receipt. */
export function getGroupChannelRunMessages(request: GroupChannelRequest) {
  assertGroupChannelRequest(request);
  const rows = db()
    .prepare(
      `SELECT * FROM bot_group_messages WHERE group_id=? AND author_kind='bot'
       AND json_extract(source,'$.run_id')=? ORDER BY seq`,
    )
    .all(request.group_id, request.run_id) as (Omit<
    BotGroupMessage,
    'source' | 'mentions'
  > & { source: string; mentions: string })[];
  return rows.map(
    (row): BotGroupMessage => ({
      ...row,
      source: JSON.parse(row.source) as Record<string, unknown>,
      mentions: JSON.parse(row.mentions) as string[],
    }),
  );
}
export function settleGroupChannelRequest(id: string) {
  return db().transaction(() => {
    const request = getGroupChannelRequest(id);
    if (!request || request.state === 'settled') return false;
    const now = new Date().toISOString();
    // This Turn is the bridge's delivery journal, not native model execution.
    // A lost provider receipt must remain unresolved rather than look complete.
    const unresolved = db()
      .prepare(
        "SELECT 1 FROM channel_outbox WHERE turn_run_id=? AND status IN ('pending','claimed','retry_wait','uploading','uploaded','sending','uncertain') LIMIT 1",
      )
      .get(request.turn_run_id);
    if (unresolved) return false;
    db()
      .prepare(
        `UPDATE turn_runs SET status='completed',completed_at=?,updated_at=?,error=NULL,revision=revision+1
      WHERE id=? AND idempotency_key=? AND provider='wechat' AND account_id=? AND source_jid=? AND lease_owner IS NULL`,
      )
      .run(
        now,
        now,
        request.turn_run_id,
        request.id,
        request.channel_account_id,
        request.source_jid,
      );
    return (
      db()
        .prepare(
          "UPDATE bot_group_channel_requests SET state='settled',settled_at=? WHERE id=? AND state='pending'",
        )
        .run(now, id).changes === 1
    );
  })();
}

export function associateGroupChannelCommand(
  turnId: string,
  request: GroupChannelRequest,
) {
  if (!/^group-channel:[a-f0-9]{48}$/.test(turnId))
    throw new Error('Invalid bridge command identity');
  return db().transaction(() => {
    assertGroupChannelRequest(request);
    const { run } = createChannelTurnRun({
      id: turnId,
      provider: 'wechat',
      accountId: request.channel_account_id,
      sourceJid: request.source_jid,
      idempotencyKey: turnId,
      correlationId: request.id,
    });
    if (run.correlationId === request.id) return;
    // An offline progress query may have created a Turn before any reply.
    // Only that unbound, unsent command can acquire an association on replay.
    const changes = db()
      .prepare(
        `UPDATE turn_runs SET correlation_id=?,updated_at=?,revision=revision+1
       WHERE id=? AND correlation_id IS NULL AND status='queued' AND lease_owner IS NULL
       AND NOT EXISTS (SELECT 1 FROM channel_outbox WHERE turn_run_id=turn_runs.id)`,
      )
      .run(request.id, new Date().toISOString(), turnId).changes;
    if (!changes)
      throw new Error('Bridge command request association conflict');
  })();
}

export function settleGroupChannelCommand(
  turnId: string,
  sharedOutboxId?: string,
) {
  if (!/^group-channel:[a-f0-9]{48}$/.test(turnId))
    throw new Error('Invalid bridge command identity');
  return db().transaction(() => {
    if (
      sharedOutboxId &&
      !db()
        .prepare(
          `SELECT 1 FROM turn_runs command
       JOIN bot_group_channel_requests request ON request.id=command.correlation_id
       JOIN channel_outbox shared ON shared.turn_run_id=request.turn_run_id
       WHERE command.id=? AND shared.id=? AND shared.status='delivered'
       AND shared.provider=command.provider AND shared.account_id=command.account_id
       AND shared.source_jid=command.source_jid`,
        )
        .get(turnId, sharedOutboxId)
    )
      return false;
    const now = new Date().toISOString();
    return (
      db()
        .prepare(
          `UPDATE turn_runs SET status='completed',completed_at=?,updated_at=?,error=NULL,
        result=CASE WHEN ? IS NULL THEN result ELSE ? END,revision=revision+1
      WHERE id=? AND idempotency_key=? AND provider='wechat' AND lease_owner IS NULL AND status!='completed'
      AND NOT EXISTS (SELECT 1 FROM channel_outbox WHERE turn_run_id=turn_runs.id AND status IN ('pending','claimed','retry_wait','uploading','uploaded','sending','uncertain'))`,
        )
        .run(
          now,
          now,
          sharedOutboxId ?? null,
          sharedOutboxId
            ? JSON.stringify({ shared_outbox_id: sharedOutboxId })
            : null,
          turnId,
          turnId,
        ).changes === 1
    );
  })();
}

export function admitGroupChannelRequest(
  raw: z.infer<typeof routeSchema> & {
    externalMessageId: string;
    content: string;
    senderName: string;
  },
  submit: (groupId: string, requestId: string, content: string) => GroupReceipt,
) {
  const input = routeSchema
    .extend({
      externalMessageId: z.string().min(1).max(512),
      content: z
        .string()
        .min(1)
        .max(16000)
        .refine((content) => !!content.trim()),
      senderName: z.string().min(1).max(256),
    })
    .strict()
    .parse(raw);
  return db().transaction(() => {
    const id =
      'group-channel-request:' +
      hash([
        input.ownerId,
        input.accountId,
        input.sourceJid,
        input.externalMessageId,
      ]);
    const digest = hash(input.content);
    const previous = getGroupChannelRequest(id);
    if (previous) {
      if (previous.payload_digest !== digest)
        throw fail('BOT_GROUP_CHANNEL_REQUEST_CONFLICT');
      assertGroupChannelRequest(previous);
      return {
        created: false,
        request: previous,
        receipt: { ...previous.receipt, replayed: true },
      };
    }
    if (
      process.env.MINICLAW_BOT_GROUPS?.trim().toLowerCase() !== 'true' ||
      process.env.MINICLAW_BOT_HANDOFFS !== 'true'
    )
      throw fail('BOT_GROUP_ADMISSION_DISABLED');
    const binding = getGroupChannelBinding(
      input.ownerId,
      input.accountId,
      input.sourceJid,
    );
    if (!binding) throw fail();
    assertGroupChannelBinding(binding);
    const receipt = submit(binding.group_id, id, input.content);
    if (
      receipt.group_id !== binding.group_id ||
      receipt.request_id !== id ||
      receipt.operation !== 'post_message'
    )
      throw fail('BOT_GROUP_CHANNEL_RECEIPT_CONFLICT');
    const message = db()
      .prepare(
        "SELECT id,seq,content,author_id FROM bot_group_messages WHERE id=? AND group_id=? AND author_kind='user'",
      )
      .get(receipt.message_id, binding.group_id) as
      | { id: string; seq: number; content: string; author_id: string }
      | undefined;
    if (
      !message ||
      message.seq !== receipt.seq ||
      message.content !== input.content ||
      message.author_id !== input.ownerId
    )
      throw fail('BOT_GROUP_CHANNEL_RECEIPT_CONFLICT');
    const run = db()
      .prepare(
        "SELECT id FROM bot_group_discussions WHERE group_id=? AND owner_user_id=? AND (root_message_id=? OR status='running') ORDER BY CASE WHEN root_message_id=? THEN 0 ELSE 1 END LIMIT 1",
      )
      .get(
        binding.group_id,
        input.ownerId,
        receipt.message_id,
        receipt.message_id,
      ) as { id: string } | undefined;
    if (!run) throw fail('BOT_GROUP_CHANNEL_DISCUSSION_REQUIRED');
    const turn = createChannelTurnRun({
      id: 'group-channel-turn:' + hash(id),
      provider: 'wechat',
      accountId: input.accountId,
      sourceJid: input.sourceJid,
      chatId: parseChannelAddress(input.sourceJid)!.externalChatId,
      idempotencyKey: id,
      correlationId: run.id,
    });
    const now = new Date().toISOString();
    db()
      .prepare(
        `INSERT INTO bot_group_channel_requests(id,binding_id,binding_revision,owner_user_id,channel_account_id,source_jid,external_message_id,payload_digest,content,sender_name,group_id,profile_id,workspace_jid,root_message_id,run_id,turn_run_id,receipt,state,created_at,settled_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,NULL)`,
      )
      .run(
        id,
        binding.id,
        binding.revision,
        input.ownerId,
        input.accountId,
        input.sourceJid,
        input.externalMessageId,
        digest,
        input.content,
        input.senderName,
        binding.group_id,
        binding.profile_id,
        binding.workspace_jid,
        message.id,
        run.id,
        turn.run.id,
        JSON.stringify(receipt),
        now,
      );
    return { created: true, request: getGroupChannelRequest(id)!, receipt };
  })();
}
