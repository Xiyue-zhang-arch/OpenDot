import { afterEach, expect, test, vi } from 'vitest';
import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent';
import { IpcTurnDeliveryTracker } from '../container/agent-runner/src/ipc-delivery.js';
import { runPiQueryAttempt } from '../container/agent-runner/src/runtime/pi/pi-runner.js';
import { mapPiEvent } from '../container/agent-runner/src/runtime/pi/pi-session.js';
import type { RuntimeEvent } from '../container/agent-runner/src/runtime/types.js';
import type { ContainerOutput } from '../container/agent-runner/src/types.js';

afterEach(() => vi.useRealTimers());

test.each([true, false])(
  'native retry keeps the input pending until its final outcome (success=%s)',
  async (succeeds) => {
    vi.useFakeTimers();
    const listeners = new Set<(event: RuntimeEvent) => void>();
    const publish = (willRetry: boolean, success: boolean) => {
      const mapped = mapPiEvent(
        {
          type: 'agent_end',
          willRetry,
          messages: [
            {
              role: 'assistant',
              content: success ? [{ type: 'text', text: '1' }] : [],
              stopReason: success ? 'stop' : 'error',
              ...(success ? {} : { errorMessage: 'Connection error.' }),
            },
          ],
        } as unknown as AgentSessionEvent,
        'native-retry-session',
      );
      if (mapped) for (const listener of listeners) listener(mapped);
    };
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const session = {
      kind: 'pi' as const,
      sessionId: 'native-retry-session',
      isStreaming: true,
      subscribe(listener: (event: RuntimeEvent) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      async prompt() {
        publish(true, false);
        start();
        await finished;
        publish(false, succeeds);
        this.isStreaming = false;
      },
      async steer() {},
      async followUp() {},
      async abort() {},
      async compact() {},
      dispose() {},
    };
    const outputs: ContainerOutput[] = [];
    const completed = vi.fn();
    const running = runPiQueryAttempt({
      runtime: { kind: 'pi', createSession: async () => session },
      sessionOptions: { cwd: '/unused', sessionDir: '/unused' },
      prompt: 'reply 1',
      containerInput: {
        prompt: 'reply 1',
        groupFolder: 'test',
        chatJid: 'web:test',
        turnId: 'input-1',
      },
      tracker: new IpcTurnDeliveryTracker(),
      emit: (output) => outputs.push(output),
      log: () => {},
      drainInput: () => [],
      shouldClose: () => false,
      shouldInterrupt: () => false,
      acceptIpcMessagesDuringQuery: false,
      onSessionId: () => {},
      onTurnActivated: () => {},
      onTurnCompleted: completed,
    });
    await started;
    try {
      await vi.advanceTimersByTimeAsync(100);
      expect(outputs.filter((output) => output.status !== 'stream')).toEqual(
        [],
      );
      expect(completed).not.toHaveBeenCalled();
    } finally {
      finish();
      await vi.advanceTimersByTimeAsync(50);
      await running;
    }
    expect(outputs.filter((output) => output.status !== 'stream')).toHaveLength(
      1,
    );
    expect(outputs.at(-1)).toMatchObject({
      status: succeeds ? 'success' : 'error',
      result: succeeds ? '1' : null,
      inputTurnCompleted: succeeds,
      finalizationReason: succeeds ? 'completed' : 'error',
    });
    expect(completed).toHaveBeenCalledTimes(succeeds ? 1 : 0);
  },
);
