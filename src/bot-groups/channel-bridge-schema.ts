import type { GroupDatabase } from './protocol.js';

/** Product associations only. Native Group execution and channel delivery keep
 * their own durable identities and receipts. Unpairing never deletes history. */
export function createGroupChannelBridgeSchema(db: GroupDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_group_channel_bindings (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_account_id TEXT NOT NULL, source_jid TEXT NOT NULL,
      group_id TEXT NOT NULL REFERENCES bot_groups(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL, workspace_jid TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
      revision INTEGER NOT NULL CHECK(revision>0),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(owner_user_id,channel_account_id,source_jid)
    );
    CREATE INDEX IF NOT EXISTS bot_group_channel_bindings_group
      ON bot_group_channel_bindings(group_id,owner_user_id);
    CREATE TABLE IF NOT EXISTS bot_group_channel_requests (
      id TEXT PRIMARY KEY,
      binding_id TEXT NOT NULL REFERENCES bot_group_channel_bindings(id) ON DELETE CASCADE,
      binding_revision INTEGER NOT NULL CHECK(binding_revision>0),
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_account_id TEXT NOT NULL, source_jid TEXT NOT NULL,
      external_message_id TEXT NOT NULL, payload_digest TEXT NOT NULL,
      content TEXT NOT NULL, sender_name TEXT NOT NULL,
      group_id TEXT NOT NULL REFERENCES bot_groups(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL, workspace_jid TEXT NOT NULL,
      root_message_id TEXT NOT NULL REFERENCES bot_group_messages(id) ON DELETE CASCADE,
      run_id TEXT NOT NULL REFERENCES bot_group_discussions(id) ON DELETE CASCADE,
      turn_run_id TEXT NOT NULL,
      receipt TEXT NOT NULL CHECK(json_valid(receipt)),
      state TEXT NOT NULL CHECK(state IN ('pending','settled')),
      created_at TEXT NOT NULL, settled_at TEXT,
      UNIQUE(owner_user_id,channel_account_id,source_jid,external_message_id),
      CHECK((state='pending' AND settled_at IS NULL) OR (state='settled' AND settled_at IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS bot_group_channel_requests_pending
      ON bot_group_channel_requests(state,created_at,id);
    CREATE INDEX IF NOT EXISTS bot_group_channel_requests_route
      ON bot_group_channel_requests(owner_user_id,channel_account_id,source_jid,created_at DESC,id);
    CREATE TRIGGER IF NOT EXISTS bot_group_channel_binding_identity
      BEFORE UPDATE OF id,owner_user_id,channel_account_id,source_jid,created_at ON bot_group_channel_bindings
      BEGIN SELECT RAISE(ABORT,'Group channel binding identity is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS bot_group_channel_request_identity
      BEFORE UPDATE OF id,binding_id,binding_revision,owner_user_id,channel_account_id,source_jid,external_message_id,payload_digest,content,sender_name,group_id,profile_id,workspace_jid,root_message_id,run_id,turn_run_id,receipt,created_at ON bot_group_channel_requests
      BEGIN SELECT RAISE(ABORT,'Group channel request identity is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS bot_group_channel_request_terminal
      BEFORE UPDATE ON bot_group_channel_requests WHEN OLD.state='settled'
      BEGIN SELECT RAISE(ABORT,'Group channel request is settled'); END;
  `);
}
