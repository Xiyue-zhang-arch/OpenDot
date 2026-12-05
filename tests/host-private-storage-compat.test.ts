import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'host-private-compat-'));
vi.mock('../src/config.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  DATA_DIR: root,
}));
const { sealHostPrivateJson, openHostPrivateJson } =
  await import('../src/runtime-config.js');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test('provider credentials round trip only within their owner, record and purpose', () => {
  const scope = {
    ownerId: 'fixture-owner',
    recordId: 'fixture-provider',
    purpose: 'smart_home.provider.credentials' as const,
  };
  const secret = { token: 'synthetic-credential-only' };
  const sealed = sealHostPrivateJson(scope, secret);
  expect(sealed).not.toContain(secret.token);
  expect(openHostPrivateJson(scope, sealed)).toEqual(secret);
  expect(() =>
    openHostPrivateJson({ ...scope, ownerId: 'other-owner' }, sealed),
  ).toThrow();
  expect(() =>
    openHostPrivateJson({ ...scope, recordId: 'other-provider' }, sealed),
  ).toThrow();
  expect(() =>
    openHostPrivateJson({ ...scope, purpose: 'mcp.call.arguments' }, sealed),
  ).toThrow();
});

test('Home checkpoint encryption flushes its key and a lost key cannot be recreated by reading', () => {
  const scope = {
    ownerId: 'fixture-owner',
    recordId: 'fixture-home',
    purpose: 'computer.home.checkpoint' as const,
  };
  const value = { revision: 1, files: { 'sample.txt': 'synthetic-only' } };
  const sealed = sealHostPrivateJson(scope, value);
  expect(openHostPrivateJson(scope, sealed)).toEqual(value);
  const keyPath = path.join(root, 'config', 'claude-provider.key');
  fs.unlinkSync(keyPath);
  expect(() => openHostPrivateJson(scope, sealed)).toThrow();
  expect(fs.existsSync(keyPath)).toBe(false);
  expect(() =>
    sealHostPrivateJson(scope, value, { requireExistingHomeKey: true }),
  ).toThrow();
  expect(fs.existsSync(keyPath)).toBe(false);
});
