import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, expect, test } from 'vitest';
import {
  assertPrivatePath,
  ensurePrivateDirectory,
} from '../src/personal-agent/private-file-storage.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'private-storage-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
test('creates a protected private directory and verifies a real file on this platform', () => {
  const directory = ensurePrivateDirectory(path.join(root, 'private'));
  const filename = path.join(directory, 'evidence.txt');
  fs.writeFileSync(filename, 'synthetic', { mode: 0o600 });
  expect(assertPrivatePath(directory, true).isDirectory()).toBe(true);
  expect(assertPrivatePath(filename, false).isFile()).toBe(true);
});
test('rejects broadened filesystem permissions rather than relying on Windows chmod bits', () => {
  const directory = ensurePrivateDirectory(path.join(root, 'unsafe'));
  if (process.platform === 'win32') {
    const result = spawnSync(
      path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/icacls.exe'),
      [directory, '/grant', '*S-1-1-0:(OI)(CI)R'],
      { windowsHide: true },
    );
    expect(result.status).toBe(0);
  } else fs.chmodSync(directory, 0o755);
  expect(() => assertPrivatePath(directory, true)).toThrow('unsafe');
});
test('rejects a linked private directory and files with multiple hard links', () => {
  const target = ensurePrivateDirectory(path.join(root, 'target'));
  const link = path.join(root, 'linked-directory');
  fs.symlinkSync(
    target,
    link,
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  expect(() => ensurePrivateDirectory(link)).toThrow('links');
  const file = path.join(target, 'original.txt');
  fs.writeFileSync(file, 'synthetic', { mode: 0o600 });
  fs.linkSync(file, path.join(target, 'copy.txt'));
  expect(() => assertPrivatePath(file, false)).toThrow('links');
});
