import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opendot-wechat-context-'));
vi.mock('../src/config.js', () => ({
  DATA_DIR: root,
  WEB_SESSION_SECRET: 'fixture-only-context-key',
}));
const tokens = await import('../src/wechat-reply-context.js');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
test('encrypted reply credentials survive module reload and remain isolated by account', async () => {
  tokens.saveWeChatReplyToken(
    'owner:account-one',
    'peer-one',
    'opaque-reply-token',
  );
  tokens.saveWeChatReplyToken(
    'owner:account-two',
    'peer-one',
    'other-account-token',
  );
  vi.resetModules();
  const reopened = await import('../src/wechat-reply-context.js');
  expect(
    reopened.loadWeChatReplyTokens('owner:account-one').get('peer-one'),
  ).toBe('opaque-reply-token');
  expect(
    reopened.loadWeChatReplyTokens('owner:account-two').get('peer-one'),
  ).toBe('other-account-token');
  const files = fs.readdirSync(path.join(root, 'config/wechat-reply-contexts'));
  for (const file of files) {
    const text = fs.readFileSync(
      path.join(root, 'config/wechat-reply-contexts', file),
      'utf8',
    );
    expect(text).not.toContain('opaque-reply-token');
    expect(text).not.toContain('other-account-token');
  }
});
test('tampered or cross-account encrypted context is rejected', () => {
  tokens.saveWeChatReplyToken('tamper-account', 'peer', 'token');
  const files = fs.readdirSync(path.join(root, 'config/wechat-reply-contexts'));
  const file = files.find((file) => {
    const full = path.join(root, 'config/wechat-reply-contexts', file);
    const previous = fs.readFileSync(full, 'utf8');
    const parsed = JSON.parse(previous);
    parsed.tag = Buffer.alloc(16).toString('base64');
    fs.writeFileSync(full, JSON.stringify(parsed));
    try {
      tokens.loadWeChatReplyTokens('tamper-account');
    } catch {
      return true;
    }
    fs.writeFileSync(full, previous);
    return false;
  });
  expect(file).toBeDefined();
  expect(() => tokens.loadWeChatReplyTokens('tamper-account')).toThrow();
});
