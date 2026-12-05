import type { BotGroupSnapshot } from '../../../../src/bot-groups/types';

/** Display only. The original approval surfaces still own every decision. */
export function groupAttentionCount(
  snapshot: BotGroupSnapshot | null,
  verified: boolean,
): number {
  if (!verified || snapshot?.membership.role !== 'owner') return 0;
  const items = new Set<string>();
  const needsReview = (state: string) =>
    state === 'pending' || state === 'uncertain';
  const tasks = [
    snapshot.discussion?.current_task,
    ...(snapshot.discussion?.awaiting ?? []).map((item) => item.task),
  ];
  for (const task of tasks) {
    if (!task) continue;
    for (const approval of task.approvals) {
      if (needsReview(approval.state))
        items.add(
          JSON.stringify([
            'artifact',
            task.workspace_jid,
            task.session_id,
            approval.id,
          ]),
        );
    }
  }
  for (const session of snapshot.discussion?.mcp_sessions ?? []) {
    for (const approval of session.mcp_approvals) {
      if (needsReview(approval.state))
        items.add(
          JSON.stringify([
            'mcp',
            session.workspace_jid,
            session.session_id,
            approval.id,
          ]),
        );
    }
  }
  for (const work of snapshot.discussion?.work ?? []) {
    if (work.state === 'awaiting_approval')
      items.add(JSON.stringify(['work', work.id]));
  }
  return items.size;
}
