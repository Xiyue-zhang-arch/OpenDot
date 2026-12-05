import { createHash } from 'node:crypto';
import type { WeChatInboundTask } from '../wechat.js';
import {
  getAgentChannelMount,
  getAgentProfileForUser,
  getRegisteredGroup,
  getChannelAccountForUser,
} from '../db.js';
import { parseChannelAddress } from '../channel-address.js';
import {
  createChannelTurnRun,
  enqueueChannelOutbox,
  getChannelOutboxItem,
  getChannelTurnRun,
  getUncertainChannelOutboxForTurn,
} from '../channel-reliability-store.js';
import { deliverChannelOutboxItem } from '../channel-outbox-delivery.js';
import { stableChannelOutboxOrdinal } from '../channel-outbox-runtime-scope.js';
import { getProductRuntime } from '../personal-agent/product-runtime-store.js';
import {
  getProductApproval,
  listProductApprovals,
  decideProductApproval,
} from '../personal-agent/approval-store.js';
import { exportApprovedWorkspaceArtifact } from '../personal-agent/workspace-artifact-export.js';
import { botGroupErrorMessage } from './errors.js';
import { BotGroupError, type GroupReceipt } from './protocol.js';
import { getBotGroupSnapshot, listBotGroups } from './store.js';
import { getDiscussion, discussionTurns } from './discussion-store.js';
import { subscribeBotGroupUpdates } from './events.js';
import {
  admitGroupChannelRequest,
  assertGroupChannelBinding,
  assertGroupChannelRequest,
  disableGroupChannelBinding,
  getGroupChannelBinding,
  getGroupChannelRequest,
  getLatestGroupChannelRequest,
  listPendingGroupChannelRequests,
  setGroupChannelBinding,
  settleGroupChannelRequest,
  getGroupChannelRunMessages,
  associateGroupChannelCommand,
  settleGroupChannelCommand,
  type GroupChannelBinding,
  type GroupChannelRequest,
} from './channel-bridge-store.js';

type Dependencies = {
  submit(
    ownerId: string,
    groupId: string,
    requestId: string,
    content: string,
  ): GroupReceipt;
  kick(groupId: string): void;
  send(sourceJid: string, text: string): Promise<string | void>;
  canSend?(sourceJid: string): boolean;
  resumeApproval(
    sessionId: string,
    ownerId: string,
    approvalId: string,
  ): Promise<void>;
  stop(
    ownerId: string,
    groupId: string,
    runId: string,
    requestId: string,
  ): Promise<void>;
};
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const identity = (scope: string) => 'group-channel:' + hash(scope).slice(0, 48);
const commandIdentity = (
  ownerId: string,
  accountId: string,
  input: WeChatInboundTask,
) =>
  identity(
    JSON.stringify([
      ownerId,
      accountId,
      input.chatJid,
      input.messageId,
      'command',
    ]),
  );
let service: GroupChannelBridgeService | undefined;
export const getGroupChannelBridgeService = () => service;

/** A durable association to an existing Group Run, never a second Agent engine. */
export class GroupChannelBridgeService {
  private stopping = false;
  private readonly jobs = new Map<string, Promise<void>>();
  private readonly exported = new Map<string, string>();
  private readonly exportRetryAfter = new Map<string, number>();
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly unsubscribe: () => void;
  constructor(private readonly deps: Dependencies) {
    this.unsubscribe = subscribeBotGroupUpdates((update) =>
      this.sweep(update.groupId),
    );
    this.timer = setInterval(() => this.sweep(), 1500);
    this.timer.unref();
  }
  sweep(groupId?: string) {
    if (this.stopping) return;
    for (const request of listPendingGroupChannelRequests()) {
      if (groupId && request.group_id !== groupId) continue;
      void this.projectOnce(request).catch(() => {
        // Canonical requests/outbox phases retain their original identities.
        // No model output or transport credential is logged here.
      });
    }
  }
  private projectOnce(request: GroupChannelRequest): Promise<void> {
    const existing = this.jobs.get(request.id);
    if (existing) return existing;
    // Register before execution: Group updates and status queries can reenter.
    const job = Promise.resolve()
      .then(() => this.project(request))
      .finally(() => this.jobs.delete(request.id));
    this.jobs.set(request.id, job);
    return job;
  }
  private async delivery(input: {
    ownerId: string;
    accountId: string;
    sourceJid: string;
    turnId: string;
    phase: string;
    text: string;
    verify: () => void;
  }) {
    input.verify();
    if (this.stopping || this.deps.canSend?.(input.sourceJid) === false)
      return false;
    const route = {
      provider: 'wechat',
      accountId: input.accountId,
      sourceJid: input.sourceJid,
      chatId: parseChannelAddress(input.sourceJid)?.externalChatId,
    };
    const outboxId = identity(input.turnId + ':' + input.phase);
    const existing = getChannelOutboxItem(outboxId);
    const payload = existing?.payload ?? { text: input.text };
    const ordinal = stableChannelOutboxOrdinal('group-channel:' + input.phase);
    enqueueChannelOutbox({
      ...route,
      id: outboxId,
      turnRunId: input.turnId,
      ordinal,
      kind: 'text',
      idempotencyKey: outboxId,
      payload,
    });
    const result = await deliverChannelOutboxItem({
      ...route,
      turnRunId: input.turnId,
      ordinal,
      kind: 'text',
      payload,
      idempotencyKey: outboxId,
      owner: 'group-channel-bridge',
      delivery: {
        mode: 'single',
        send: async () => {
          input.verify();
          const receipt = await this.deps.send(
            input.sourceJid,
            (payload as { text: string }).text,
          );
          if (!receipt)
            throw new Error('WeChat transport acceptance was not confirmed');
          return { providerMessageId: receipt };
        },
      },
    });
    return result.status === 'delivered';
  }
  private boundDelivery(
    request: GroupChannelRequest,
    phase: string,
    text: string,
  ) {
    return this.delivery({
      ownerId: request.owner_user_id,
      accountId: request.channel_account_id,
      sourceJid: request.source_jid,
      turnId: request.turn_run_id,
      phase,
      text,
      verify: () => {
        assertGroupChannelRequest(request);
      },
    });
  }
  private approvals(request: GroupChannelRequest) {
    return [
      ...new Set(
        discussionTurns(request.run_id).map((turn) => turn.session_id),
      ),
    ].flatMap((session) =>
      listProductApprovals(session, request.owner_user_id),
    );
  }
  private name(binding: GroupChannelBinding) {
    return (
      getAgentProfileForUser(binding.profile_id, binding.owner_user_id)?.name ??
      '论文助手'
    );
  }
  private finalText(request: GroupChannelRequest) {
    const run = getDiscussion(request.run_id);
    const snapshot = getBotGroupSnapshot(
      request.owner_user_id,
      request.group_id,
    );
    const replies = getGroupChannelRunMessages(request);
    const action =
      run?.status === 'completed'
        ? 'finish'
        : run?.status === 'waiting_user'
          ? 'wait_for_user'
          : undefined;
    const latestReplies = [...replies].reverse();
    const conclusion =
      latestReplies.find(
        (message) =>
          action &&
          message.author_id === run?.coordinator_profile_id &&
          message.source?.action === action,
      ) ??
      latestReplies.find(
        (message) => message.author_id === run?.coordinator_profile_id,
      ) ??
      replies.at(-1);
    const label =
      run?.status === 'completed'
        ? '已完成'
        : run?.status === 'waiting_user'
          ? '等待你补充信息'
          : run?.status === 'cancelled'
            ? '已停止'
            : '未完成';
    return (
      `${snapshot.group.name}的讨论${label}。\n任务编号 ${request.id.slice(-8)}\n` +
      (conclusion ? `${conclusion.author_name}\n${conclusion.content}` : '') +
      (run?.error_code
        ? '\n原因：' + (botGroupErrorMessage(run.error_code) ?? run.error_code)
        : '')
    );
  }
  private savedPaths(request: GroupChannelRequest) {
    return this.approvals(request)
      .filter(
        (approval) =>
          approval.state === 'completed' &&
          getProductRuntime(approval.session_id)?.workspace_jid ===
            request.workspace_jid,
      )
      .map((approval) => {
        assertGroupChannelRequest(request);
        const key = request.id + ':' + approval.id;
        let destination = this.exported.get(key);
        if (!destination) {
          destination = exportApprovedWorkspaceArtifact(
            approval.id,
            request.owner_user_id,
            () => {
              assertGroupChannelRequest(request);
            },
          ).absolutePath;
          this.exported.set(key, destination);
        }
        return destination;
      });
  }
  private resultText(
    request: GroupChannelRequest,
    paths = this.savedPaths(request),
  ) {
    return (
      this.finalText(request) +
      (paths.length ? '\n\n已保存成果\n' + paths.join('\n') : '')
    );
  }
  private async project(request: GroupChannelRequest) {
    const binding = assertGroupChannelRequest(request);
    const run = getDiscussion(request.run_id);
    if (!run) return;
    const approvals = this.approvals(request);
    let paths: string[] = [];
    // Local completion does not depend on the phone being online. The cache is
    // only a performance aid; restart re-verifies the exclusive file and digest.
    if (run.status !== 'running') {
      if ((this.exportRetryAfter.get(request.id) ?? 0) > Date.now()) return;
      try {
        paths = this.savedPaths(request);
      } catch {
        this.exportRetryAfter.set(request.id, Date.now() + 30000);
        const failedExport = approvals.find(
          (approval) =>
            approval.state === 'completed' &&
            getProductRuntime(approval.session_id)?.workspace_jid ===
              request.workspace_jid &&
            !this.exported.has(request.id + ':' + approval.id),
        );
        await this.boundDelivery(
          request,
          'export-pending:' + (failedExport?.id ?? request.id),
          '群内讨论已结束，审批后的成果尚未保存到论文目录。已保留成果，不会覆盖原文件。请检查论文目录与 OpenDot成果 文件夹的权限；恢复后系统会继续保存并回传结果。',
        );
        return;
      }
    }
    if (
      this.deps.canSend?.(request.source_jid) === false ||
      getUncertainChannelOutboxForTurn(request.turn_run_id)
    )
      return;
    const snapshot = getBotGroupSnapshot(
      request.owner_user_id,
      request.group_id,
    );
    // A recovered terminal task needs its result, not a late "task received".
    // Preserve and reconcile any previously journaled ACK; never erase receipts.
    if (
      run.status === 'running' ||
      getChannelOutboxItem(identity(request.turn_run_id + ':ack'))
    )
      await this.boundDelivery(
        request,
        'ack',
        `${this.name(binding)}已收到你的任务。\n需求复述：${request.content}\n已交给${snapshot.group.name}协作。\n任务编号 ${request.id.slice(-8)}。发送 /team status 查询进度，/team stop 停止。`,
      );
    if (getUncertainChannelOutboxForTurn(request.turn_run_id)) return;
    for (const approval of approvals.filter(
      (approval) => approval.state === 'pending',
    )) {
      await this.boundDelivery(
        request,
        'approval:' + approval.id,
        `${this.name(binding)}需要你确认以下成果内容。确认后将新建到论文工作目录的 OpenDot成果 文件夹，不覆盖原文件。\n\n${approval.content}\n\n确认请发送\n/approve ${approval.id} ${approval.parameters_digest.slice(0, 12)}\n拒绝请发送\n/deny ${approval.id} ${approval.parameters_digest.slice(0, 12)}`,
      );
      if (getUncertainChannelOutboxForTurn(request.turn_run_id)) return;
    }
    if (run.status === 'running') return;
    const text = this.resultText(request, paths);
    if (await this.boundDelivery(request, 'final', text))
      settleGroupChannelRequest(request.id);
  }
  private async commandReply(
    ownerId: string,
    accountId: string,
    input: WeChatInboundTask,
    text: string,
    verify: () => void,
  ) {
    const id = commandIdentity(ownerId, accountId, input);
    createChannelTurnRun({
      id,
      provider: 'wechat',
      accountId,
      sourceJid: input.chatJid,
      idempotencyKey: id,
    });
    if (
      await this.delivery({
        ownerId,
        accountId,
        sourceJid: input.chatJid,
        turnId: id,
        phase: 'reply',
        text,
        verify,
      })
    )
      settleGroupChannelCommand(id);
  }
  private async sharedFinalReply(
    ownerId: string,
    accountId: string,
    input: WeChatInboundTask,
    request: GroupChannelRequest,
    verify: () => void,
  ) {
    assertGroupChannelRequest(request);
    const id = commandIdentity(ownerId, accountId, input);
    // Persist before delivery so replay after a crash still uses this request.
    associateGroupChannelCommand(id, request);
    await this.projectOnce(request);
    let final = getChannelOutboxItem(identity(request.turn_run_id + ':final'));
    // An existing job may have read "running" just before completion.
    if (!final && getDiscussion(request.run_id)?.status !== 'running') {
      await this.projectOnce(request);
      final = getChannelOutboxItem(identity(request.turn_run_id + ':final'));
    }
    if (final?.status === 'delivered') settleGroupChannelCommand(id, final.id);
    else if (getUncertainChannelOutboxForTurn(request.turn_run_id))
      await this.commandReply(
        ownerId,
        accountId,
        input,
        '任务结果已保留，但微信发送回执尚未确认，为避免重复通知不会自动重发。需要查看结果时，请再发送一次 /team status。',
        verify,
      );
  }
  async handleInbound(
    ownerId: string,
    accountId: string,
    input: WeChatInboundTask,
  ): Promise<boolean> {
    if (this.stopping) throw new Error('Group channel bridge is stopping');
    const binding = getGroupChannelBinding(ownerId, accountId, input.chatJid);
    const control = /^\/(team|approve|deny)(?:\s+([\s\S]*))?$/i.exec(
      input.content.trim(),
    );
    if (!control && !binding?.enabled) return false;
    const verifyPair = () => {
      const paired = getRegisteredGroup(input.chatJid);
      const account = getChannelAccountForUser(accountId, ownerId);
      const address = parseChannelAddress(input.chatJid);
      if (
        paired?.created_by !== ownerId ||
        paired.channel_account_id !== accountId ||
        !account?.enabled ||
        account.provider !== 'wechat' ||
        account.auth_status !== 'authorized' ||
        address?.provider !== 'wechat' ||
        (address.channelAccountId
          ? address.channelAccountId !== accountId
          : !account.is_legacy_default)
      )
        throw new BotGroupError('BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE');
    };
    verifyPair();
    if (control) {
      const commandId = commandIdentity(ownerId, accountId, input);
      const previous = getChannelTurnRun(commandId);
      if (previous?.status === 'completed') return true;
      const reply = getChannelOutboxItem(identity(commandId + ':reply'));
      if (reply) {
        await this.commandReply(
          ownerId,
          accountId,
          input,
          (reply.payload as { text: string }).text,
          verifyPair,
        );
        return true;
      }
      if (previous?.correlationId?.startsWith('group-channel-request:')) {
        const request = getGroupChannelRequest(previous.correlationId);
        if (!request)
          throw new Error('Original group channel request is unavailable');
        await this.sharedFinalReply(
          ownerId,
          accountId,
          input,
          request,
          verifyPair,
        );
        return true;
      }
      let text = '';
      const action = control[1].toLowerCase(),
        argument = (control[2] ?? '').trim();
      try {
        if (action === 'team' && argument === 'off') {
          disableGroupChannelBinding(ownerId, accountId, input.chatJid);
          text =
            '已关闭群协作入口。后续消息继续由当前微信绑定的 Dot 私聊处理。';
        } else if (
          action === 'team' &&
          (argument === 'status' || argument === 'stop')
        ) {
          if (!binding?.enabled)
            throw new BotGroupError('BOT_GROUP_CHANNEL_BINDING_UNAVAILABLE');
          assertGroupChannelBinding(binding);
          const request = getLatestGroupChannelRequest(
            ownerId,
            accountId,
            input.chatJid,
          );
          if (!request) text = '已连接群协作，目前还没有从微信提交的任务。';
          else {
            assertGroupChannelRequest(request);
            const run = getDiscussion(request.run_id);
            if (argument === 'stop' && run?.status === 'running')
              await this.deps.stop(
                ownerId,
                request.group_id,
                request.run_id,
                identity(
                  JSON.stringify([
                    ownerId,
                    accountId,
                    input.chatJid,
                    input.messageId,
                    'stop',
                  ]),
                ),
              );
            const current = getDiscussion(request.run_id);
            if (
              argument === 'status' &&
              current?.status !== 'running' &&
              !getUncertainChannelOutboxForTurn(request.turn_run_id) &&
              (request.state === 'pending' || previous?.status === 'queued')
            ) {
              await this.sharedFinalReply(
                ownerId,
                accountId,
                input,
                request,
                verifyPair,
              );
              return true;
            }
            text =
              current?.status === 'running' && argument !== 'stop'
                ? '任务正在执行。\n' +
                  current.activity +
                  '\n任务编号 ' +
                  request.id.slice(-8)
                : this.resultText(request);
          }
        } else if (action === 'approve' || action === 'deny') {
          const [approvalId, digest, ...extra] = argument.split(/\s+/);
          if (!binding?.enabled || extra.length || !approvalId || !digest)
            throw new Error('请复制通知中的完整确认或拒绝命令。');
          assertGroupChannelBinding(binding);
          const request = listPendingGroupChannelRequests().find(
            (request) =>
              request.binding_id === binding.id &&
              this.approvals(request).some(
                (approval) => approval.id === approvalId,
              ),
          );
          if (!request)
            throw new Error('这项确认不属于当前微信任务，或原任务已经结束。');
          assertGroupChannelRequest(request);
          const approval = getProductApproval(approvalId, ownerId);
          if (approval.parameters_digest.slice(0, 12) !== digest)
            throw new Error('确认内容的摘要不匹配，请复制最新通知中的命令。');
          const notice = getChannelOutboxItem(
            identity(request.turn_run_id + ':approval:' + approval.id),
          );
          if (action === 'approve' && notice?.status !== 'delivered')
            throw new Error(
              '尚未确认完整内容通知已发送，请先在网页核对该审批。',
            );
          decideProductApproval(
            ownerId,
            approval.id,
            approval.parameters_digest,
            action === 'approve' ? 'approve' : 'deny',
            identity(
              JSON.stringify([
                ownerId,
                accountId,
                input.chatJid,
                input.messageId,
                action,
              ]),
            ),
          );
          await this.deps.resumeApproval(
            approval.session_id,
            ownerId,
            approval.id,
          );
          this.deps.kick(request.group_id);
          text =
            action === 'approve'
              ? '已确认该成果的完整内容，任务继续执行。'
              : '已拒绝这项写入。';
        } else if (action === 'team' && argument) {
          const groups = listBotGroups(ownerId).filter(
            (group) => group.id === argument || group.name === argument,
          );
          if (groups.length !== 1)
            throw new Error('未找到唯一的群，请发送 /team 查看群名后重试。');
          const mount = getAgentChannelMount(input.chatJid);
          if (!mount?.agent_profile_id || mount.owner_user_id !== ownerId)
            throw new Error('当前微信会话尚未绑定 Dot。');
          const next = setGroupChannelBinding({
            ownerId,
            accountId,
            sourceJid: input.chatJid,
            groupId: groups[0].id,
            profileId: mount.agent_profile_id,
          });
          text = `${this.name(next)}已连接${groups[0].name}。后续直接发送任务即可。\n/team status 查看进度\n/team stop 停止任务\n/team off 恢复普通私聊`;
        } else {
          const names = listBotGroups(ownerId)
            .map((group) => group.name)
            .join('、');
          text =
            (binding?.enabled ? '群协作已开启。' : '群协作尚未开启。') +
            '\n可用群：' +
            names +
            '\n发送 /team 群名 连接群。\n/team status 查询任务，/team off 恢复私聊。';
        }
      } catch (error) {
        text =
          error instanceof BotGroupError
            ? (botGroupErrorMessage(error.code) ??
              '群协作配置已变化，请在网页检查微信配对、群成员和任务授权。')
            : error instanceof Error
              ? error.message
              : '命令暂时无法完成。';
      }
      await this.commandReply(ownerId, accountId, input, text, verifyPair);
      this.sweep();
      return true;
    }
    try {
      assertGroupChannelBinding(binding!);
      const result = admitGroupChannelRequest(
        {
          ownerId,
          accountId,
          sourceJid: input.chatJid,
          externalMessageId: input.messageId,
          content: input.content,
          senderName: input.senderName,
        },
        (groupId, requestId, content) =>
          this.deps.submit(ownerId, groupId, requestId, content),
      );
      this.deps.kick(result.request.group_id);
      this.sweep(result.request.group_id);
    } catch (error) {
      if (!(error instanceof BotGroupError)) throw error;
      await this.commandReply(
        ownerId,
        accountId,
        input,
        botGroupErrorMessage(error.code) ??
          '任务尚未提交。请检查群协作绑定、成员和工具授权后重试。',
        verifyPair,
      );
    }
    return true;
  }
  async close() {
    this.stopping = true;
    clearInterval(this.timer);
    this.unsubscribe();
    await Promise.allSettled([...this.jobs.values()]);
  }
}
export function startGroupChannelBridgeService(deps: Dependencies) {
  service = new GroupChannelBridgeService(deps);
  service.sweep();
  return service;
}
