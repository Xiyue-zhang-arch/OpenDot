import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, expect, test, vi } from 'vitest';
const root = fs.mkdtempSync(
  path.join(os.tmpdir(), 'workspace-artifact-export-'),
);
vi.mock('../src/config.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DATA_DIR: root,
  STORE_DIR: path.join(root, 'db'),
  GROUPS_DIR: path.join(root, 'groups'),
}));
const db = await import('../src/db.js');
const approvals = await import('../src/personal-agent/approval-store.js');
const artifacts = await import('../src/personal-agent/artifact-effect.js');
const exports =
  await import('../src/personal-agent/workspace-artifact-export.js');
const privateStorage =
  await import('../src/personal-agent/private-file-storage.js');
let ordinal = 0;
beforeAll(() => {
  db.initDatabase();
  const stamp = new Date().toISOString();
  for (const owner of ['alice', 'bob'])
    db.createUser({
      id: owner,
      username: owner,
      password_hash: 'fixture',
      display_name: owner,
      role: 'admin',
      status: 'active',
      must_change_password: false,
      created_at: stamp,
      updated_at: stamp,
    });
});
afterAll(() => {
  db.closeDatabase();
  fs.rmSync(root, { recursive: true, force: true });
});
function fixture(approved = true) {
  const folder = 'paper-' + randomUUID();
  const customCwd = path.join(root, folder);
  fs.mkdirSync(customCwd);
  const jid = 'web:' + folder;
  db.setRegisteredGroup(jid, {
    name: 'Paper',
    folder,
    customCwd,
    created_by: 'alice',
    executionMode: 'host',
    is_home: false,
    added_at: new Date().toISOString(),
  });
  const sessionId = randomUUID();
  db.createAgent(
    {
      id: sessionId,
      chat_jid: jid,
      group_folder: folder,
      name: 'Paper task',
      kind: 'conversation',
      prompt: '',
      status: 'idle',
      created_by: 'alice',
      created_at: new Date().toISOString(),
      completed_at: null,
      result_summary: null,
      last_im_jid: null,
      spawned_from_jid: null,
    },
    { kind: 'pi-durable', providerId: 'fixture', configFingerprint: 'frozen' },
  );
  const row = approvals.requestArtifactApproval(
    sessionId,
    ++ordinal,
    '经批准的合成论文任务成果 SYNTHETIC',
  );
  if (approved) {
    approvals.decideProductApproval(
      'alice',
      row.id,
      row.parameters_digest,
      'approve',
      randomUUID(),
    );
    artifacts.executeApprovedArtifact(row.id, 'alice', () => {});
  }
  return { row, customCwd, jid, sessionId };
}
test('exports only approved exact content into the trusted local workspace and retries without rewriting', () => {
  const { row, customCwd } = fixture();
  const receipt = exports.exportApprovedWorkspaceArtifact(row.id, 'alice');
  expect(receipt.absolutePath).toBe(
    path.join(customCwd, 'OpenDot成果', row.id + '.md'),
  );
  expect(receipt.relativePath).toBe(`OpenDot成果/${row.id}.md`);
  expect(receipt.contentDigest).toBe(row.content_digest);
  expect(fs.readFileSync(receipt.absolutePath, 'utf8')).toBe(row.content);
  const before = fs.statSync(receipt.absolutePath);
  expect(exports.exportApprovedWorkspaceArtifact(row.id, 'alice')).toEqual(
    receipt,
  );
  expect(fs.statSync(receipt.absolutePath).mtimeMs).toBe(before.mtimeMs);
  expect(fs.readdirSync(path.dirname(receipt.absolutePath))).toEqual([
    row.id + '.md',
  ]);
}, 20000);
test('rejects an unapproved artifact and a different owner before creating an output directory', () => {
  const { row, customCwd } = fixture(false);
  expect(() =>
    exports.exportApprovedWorkspaceArtifact(row.id, 'alice'),
  ).toThrow('completed');
  expect(() =>
    exports.exportApprovedWorkspaceArtifact(row.id, 'bob'),
  ).toThrow();
  expect(fs.existsSync(path.join(customCwd, 'OpenDot成果'))).toBe(false);
});
test('does not overwrite a conflicting existing output', () => {
  const { row, customCwd } = fixture();
  const directory = privateStorage.ensurePrivateDirectory(
    path.join(customCwd, 'OpenDot成果'),
  );
  const target = path.join(directory, row.id + '.md');
  fs.writeFileSync(target, 'existing user content', { mode: 0o600 });
  expect(() =>
    exports.exportApprovedWorkspaceArtifact(row.id, 'alice'),
  ).toThrow('uncertain');
  expect(fs.readFileSync(target, 'utf8')).toBe('existing user content');
}, 20000);
test('rejects a destination junction pointing outside the workspace without creating a file there', () => {
  const { row, customCwd } = fixture();
  const outside = path.join(root, 'outside-' + randomUUID());
  fs.mkdirSync(outside);
  fs.symlinkSync(
    outside,
    path.join(customCwd, 'OpenDot成果'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  expect(() =>
    exports.exportApprovedWorkspaceArtifact(row.id, 'alice'),
  ).toThrow('links');
  expect(fs.readdirSync(outside)).toEqual([]);
}, 20000);
