import fs from 'node:fs';
import path from 'node:path';
import { getRegisteredGroup, getUserById } from '../db.js';
import { canExecuteOnHost } from '../host-execution-policy.js';
import { getProductApproval, digestText } from './approval-store.js';
import { requireProductRuntime } from './product-runtime-store.js';
import { readApprovedArtifact } from './artifact-effect.js';
import {
  assertPrivatePath,
  ensurePrivateDirectory,
  syncDirectory,
} from './private-file-storage.js';

/** This export has no model-supplied target. The completed exact-content approval
 * determines the owner, Session, workspace and immutable filename. */
export function exportApprovedWorkspaceArtifact(
  approvalId: string,
  ownerId: string,
  authorizeRequest: () => void = () => {},
) {
  authorizeRequest();
  const approval = getProductApproval(approvalId, ownerId);
  if (approval.state !== 'completed')
    throw new Error('Only a completed approved artifact can be exported');
  const runtime = requireProductRuntime(approval.session_id, ownerId);
  const workspace = getRegisteredGroup(runtime.workspace_jid);
  const owner = getUserById(ownerId);
  if (
    !workspace ||
    workspace.created_by !== ownerId ||
    workspace.executionMode !== 'host' ||
    !workspace.customCwd ||
    !path.isAbsolute(workspace.customCwd) ||
    !owner ||
    !canExecuteOnHost(owner)
  )
    throw new Error('An authorized local workspace is required for export');
  const root = fs.realpathSync(workspace.customCwd);
  if (!fs.statSync(root).isDirectory())
    throw new Error('Workspace root is not a directory');
  const destination = path.join(root, 'OpenDot成果');
  const content = readApprovedArtifact(approvalId, ownerId);
  const authorize = () => {
    authorizeRequest();
    const liveOwner = getUserById(ownerId);
    const current = getProductApproval(approvalId, ownerId);
    const live = getRegisteredGroup(
      requireProductRuntime(current.session_id, ownerId).workspace_jid,
    );
    if (
      current.state !== 'completed' ||
      current.content_digest !== approval.content_digest ||
      !live ||
      !live.customCwd ||
      live.customCwd !== workspace.customCwd ||
      live.created_by !== ownerId ||
      live.executionMode !== 'host' ||
      !liveOwner ||
      !canExecuteOnHost(liveOwner) ||
      fs.realpathSync(live.customCwd) !== root
    )
      throw new Error('Workspace export authority changed');
  };
  authorize();
  ensurePrivateDirectory(destination);
  const absolutePath = path.join(destination, `${approvalId}.md`);
  authorize();
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(absolutePath, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  if (descriptor !== undefined) {
    try {
      // Recheck the fixed parent before writing, including existing junctions.
      assertPrivatePath(destination, true);
      if (fs.realpathSync(destination) !== destination)
        throw new Error('Workspace export directory changed');
      authorize();
      fs.writeFileSync(descriptor, content, 'utf8');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    syncDirectory(destination);
  }
  assertPrivatePath(destination, true);
  const before = assertPrivatePath(absolutePath, false);
  if (before.size > 65536)
    throw new Error('Workspace artifact exceeds its limit');
  const input = fs.openSync(
    absolutePath,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
  );
  try {
    const stat = fs.fstatSync(input);
    if (
      stat.ino !== before.ino ||
      stat.dev !== before.dev ||
      stat.nlink !== 1 ||
      !stat.isFile() ||
      stat.size > 65536 ||
      digestText(fs.readFileSync(input, 'utf8')) !== approval.content_digest
    )
      throw new Error(
        'Workspace export is uncertain; existing content was not overwritten',
      );
  } finally {
    fs.closeSync(input);
  }
  authorize();
  return {
    relativePath: `OpenDot成果/${approvalId}.md`,
    absolutePath,
    contentDigest: approval.content_digest,
  };
}
