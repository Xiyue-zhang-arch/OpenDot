import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MessageInput } from '../../src/components/chat/MessageInput';
import { useAuthStore, type UserPublic } from '../../src/stores/auth';
import type { QueuedFollowUp } from '../../src/stores/chat';
import '../../src/styles/globals.css';
import '../../src/styles/product.css';
import '../../src/styles/interface.css';
import '../../src/styles/conversation.css';
import '../../src/styles/composer.css';

function user(id: string) {
  return { id, username: id, role: 'admin', status: 'active' } as UserPublic;
}
useAuthStore.setState({
  authenticated: true,
  initialized: true,
  user: user('account-a'),
});
let resolveSend: ((result: boolean) => void) | undefined;
const queueClaimEnabled =
  new URLSearchParams(location.search).get('queue-claim') === '1';
function App() {
  const [conversation, setConversation] = useState('first');
  const [sent, setSent] = useState(0);
  const [queueActions, setQueueActions] = useState(0);
  const [queuedFollowUps, setQueuedFollowUps] = useState<QueuedFollowUp[]>(
    () =>
      queueClaimEnabled
        ? [
            {
              id: 'synthetic-queued-message',
              chat_jid: 'first',
              sender: 'account-a',
              sender_name: '账户 A',
              content: '原始排队消息',
              timestamp: '2026-12-03T08:00:00.000Z',
              delivery_mode: 'queue',
              delivery_status: 'queued',
              delivery_priority: 0,
            },
          ]
        : [],
  );
  return (
    <main style={{ height: '100dvh' }}>
      <div>
        <button
          onClick={() => useAuthStore.setState({ user: user('account-a') })}
        >
          账户 A
        </button>
        <button
          onClick={() => useAuthStore.setState({ user: user('account-b') })}
        >
          账户 B
        </button>
        <button onClick={() => setConversation('first')}>会话一</button>
        <button onClick={() => setConversation('second')}>会话二</button>
        <button onClick={() => resolveSend?.(true)}>确认发送</button>
        <button onClick={() => resolveSend?.(false)}>拒绝发送</button>
        <output aria-label="发送次数">{sent}</output>
        {queueClaimEnabled && (
          <>
            <button onClick={() => setQueuedFollowUps([])}>模拟队列接管</button>
            <output aria-label="队列操作次数">{queueActions}</output>
          </>
        )}
      </div>
      <MessageInput
        groupJid={conversation}
        queuedFollowUps={queueClaimEnabled ? queuedFollowUps : undefined}
        onFollowUpAction={
          queueClaimEnabled
            ? () => {
                setQueueActions((n) => n + 1);
                return true;
              }
            : undefined
        }
        onSend={() => {
          setSent((n) => n + 1);
          return new Promise<boolean>((resolve) => {
            resolveSend = resolve;
          });
        }}
      />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
