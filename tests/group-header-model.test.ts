import { describe, expect, test } from 'vitest';
import type { BotGroupSnapshot } from '../src/bot-groups/types';
import { groupAttentionCount } from '../web/src/features/bot-groups/group-header-model';

const task = (session = 'session-1', workspace = 'workspace-1') => ({
  session_id: session,
  workspace_jid: workspace,
  approvals: [
    { id: 'review-1', state: 'pending' },
    { id: 'review-2', state: 'uncertain' },
    { id: 'done', state: 'completed' },
    { id: 'denied', state: 'denied' },
  ],
});
const snapshot = (discussion: Record<string, unknown>) =>
  ({
    membership: { role: 'owner' },
    discussion,
  }) as unknown as BotGroupSnapshot;

describe('Group header attention count', () => {
  test('only the owner with a verified snapshot sees review counts', () => {
    const owner = snapshot({ current_task: task() });
    expect(groupAttentionCount(owner, true)).toBe(2);
    expect(groupAttentionCount(owner, false)).toBe(0);
    expect(groupAttentionCount(null, true)).toBe(0);
    const member = {
      ...owner,
      membership: { ...owner.membership, role: 'member' as const },
    };
    expect(groupAttentionCount(member, true)).toBe(0);
  });

  test('the same approval in current and parked views is counted once', () => {
    expect(
      groupAttentionCount(
        snapshot({
          current_task: task(),
          awaiting: [{ task: task() }, { task: null }],
        }),
        true,
      ),
    ).toBe(2);
  });

  test('identical IDs in separate sessions and workspaces remain separate', () => {
    expect(
      groupAttentionCount(
        snapshot({
          current_task: task(),
          awaiting: [
            { task: task('session-2') },
            { task: task('session-1', 'workspace-2') },
          ],
        }),
        true,
      ),
    ).toBe(6);
  });

  test('MCP reviews and undecided work count without completed outcomes', () => {
    expect(
      groupAttentionCount(
        snapshot({
          mcp_sessions: [
            {
              session_id: 'session-1',
              workspace_jid: 'workspace-1',
              mcp_approvals: [
                { id: 'tool-1', state: 'pending' },
                { id: 'tool-2', state: 'uncertain' },
                { id: 'tool-3', state: 'completed' },
              ],
            },
          ],
          work: [
            { id: 'work-1', state: 'awaiting_approval' },
            { id: 'work-1', state: 'awaiting_approval' },
            { id: 'work-2', state: 'authorized' },
            { id: 'work-3', state: 'denied' },
          ],
        }),
        true,
      ),
    ).toBe(3);
  });
});
