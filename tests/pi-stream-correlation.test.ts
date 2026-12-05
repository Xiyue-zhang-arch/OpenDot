import { expect, test } from 'vitest';

import { IpcTurnDeliveryTracker } from '../container/agent-runner/src/ipc-delivery.js';
import { runPiQueryAttempt } from '../container/agent-runner/src/runtime/pi/pi-runner.js';
import type { RuntimeEvent } from '../container/agent-runner/src/runtime/types.js';
import type {
  ContainerOutput,
  StreamEvent,
} from '../container/agent-runner/src/types.js';
import { RunStreamFence } from '../src/run-stream-fence.js';

test.each([
  { name: 'cold main', agentId: undefined, warm: false },
  { name: 'cold conversation', agentId: 'conversation', warm: false },
  { name: 'warm main', agentId: undefined, warm: true },
  { name: 'warm conversation', agentId: 'conversation', warm: true },
])('$name forwards deltas before the Pi result is ready', async (scenario) => {
  const runtimeJid = scenario.agentId
    ? `web:test#agent:${scenario.agentId}`
    : 'web:test';
  const runId = 'run-current';
  const turnId = 'turn-current';
  const fence = new RunStreamFence();
  fence.start(runtimeJid, runId);

  const listeners = new Set<(event: RuntimeEvent) => void>();
  const emit = (event: RuntimeEvent) => {
    for (const listener of listeners) listener(event);
  };
  let start!: () => void;
  const started = new Promise<void>((resolve) => (start = resolve));
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const session = {
    kind: 'pi' as const,
    sessionId: 'pi-session',
    isStreaming: true,
    subscribe(listener: (event: RuntimeEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async prompt() {
      start();
      await finished;
    },
    async steer() {},
    async followUp() {},
    async abort() {},
    async compact() {},
    dispose() {},
  };
  const outputs: ContainerOutput[] = [];
  const visible: string[] = [];
  const observe = (event: StreamEvent) =>
    event.queryRunId
      ? fence.observeExact(runtimeJid, event.queryRunId, event.turnId)
      : fence.observe(runtimeJid, event.turnId);
  const running = runPiQueryAttempt({
    runtime: { kind: 'pi', createSession: async () => session },
    sessionOptions: {
      cwd: '/unused',
      sessionDir: '/unused',
      ...(scenario.warm ? { sessionId: 'pi-session' } : {}),
    },
    prompt: 'reply in two parts',
    containerInput: {
      prompt: 'reply in two parts',
      groupFolder: 'test',
      chatJid: 'web:test',
      agentId: scenario.agentId,
      turnId,
      queryRunId: runId,
    },
    tracker: new IpcTurnDeliveryTracker(),
    emit(output) {
      outputs.push(output);
      const event = output.streamEvent;
      if (event?.eventType === 'text_delta' && observe(event).accepted) {
        visible.push(event.text || '');
      }
    },
    log: () => {},
    drainInput: () => [],
    shouldClose: () => false,
    shouldInterrupt: () => false,
    acceptIpcMessagesDuringQuery: false,
    onSessionId: () => {},
    onTurnActivated: () => {},
    onTurnCompleted: () => {},
  });

  await started;
  try {
    emit({ type: 'text_delta', delta: 'first ', sessionId: session.sessionId });
    expect(outputs.some((output) => output.sourceKind === 'sdk_final')).toBe(
      false,
    );
    expect(visible).toEqual(['first ']);

    emit({ type: 'text_delta', delta: 'second', sessionId: session.sessionId });
    expect(visible.join('')).toBe('first second');
    expect(outputs[0].streamEvent).toMatchObject({ turnId, queryRunId: runId });

    // A replacement must still reject the previous run's delayed fragments.
    fence.start(runtimeJid, 'run-replacement');
    expect(observe(outputs[0].streamEvent!).accepted).toBe(false);
  } finally {
    emit({
      type: 'result',
      sessionId: session.sessionId,
      result: {
        text: 'first second',
        sessionId: session.sessionId,
        finalizationReason: 'completed',
      },
    });
    finish();
    await running;
  }
});
