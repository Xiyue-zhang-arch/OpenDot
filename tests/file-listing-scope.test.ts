import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { UserPublic } from '../web/src/stores/auth';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../web/src/api/client', () => ({
  api: { get: mocks.get },
  apiFetch: vi.fn(),
  computeUploadTimeoutMs: vi.fn(),
}));

import { useAuthStore } from '../web/src/stores/auth';
import {
  fileListingKey,
  useFileStore,
  type FileEntry,
} from '../web/src/stores/files';

const user = (id: string) => ({ id }) as UserPublic;
const file = (name: string): FileEntry => ({
  name,
  path: name,
  type: 'file',
  size: 3,
  modifiedAt: '2026-12-04T00:00:00Z',
  isSystem: false,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
type Response = { files: FileEntry[]; currentPath: string };
const listing = (jid = 'workspace-a', path = '', owner = 'owner-a') =>
  useFileStore.getState().listings[fileListingKey(owner, jid, path)];

beforeEach(() => {
  mocks.get.mockReset();
  useAuthStore.setState({ user: user('owner-a') });
  useFileStore.setState({
    files: {},
    currentPath: {},
    listings: {},
    loading: false,
    error: null,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

test('a failed first read is distinct from an empty directory and retry recovers', async () => {
  mocks.get.mockRejectedValueOnce({
    message: 'Synthetic directory unavailable',
  });
  await useFileStore.getState().loadFiles('workspace-a');
  expect(listing()).toMatchObject({
    ownerId: 'owner-a',
    jid: 'workspace-a',
    path: '',
    loading: false,
    error: 'Synthetic directory unavailable',
  });
  expect(useFileStore.getState().files['workspace-a']).toBeUndefined();

  mocks.get.mockResolvedValueOnce({ files: [], currentPath: '' });
  await useFileStore.getState().loadFiles('workspace-a');
  expect(listing()).toMatchObject({ loading: false, error: null });
  expect(useFileStore.getState().files['workspace-a']).toEqual([]);
});

test('a refresh error preserves prior entries while its own listing reports failure', async () => {
  mocks.get.mockResolvedValueOnce({
    files: [file('prior.md')],
    currentPath: '',
  });
  await useFileStore.getState().loadFiles('workspace-a');
  mocks.get.mockRejectedValueOnce(new Error('Refresh failed'));
  await useFileStore.getState().loadFiles('workspace-a');
  expect(
    useFileStore.getState().files['workspace-a'].map((value) => value.name),
  ).toEqual(['prior.md']);
  expect(listing()).toMatchObject({ loading: false, error: 'Refresh failed' });
});

test('parallel workspaces retain independent loading and failure states', async () => {
  const pendingA = deferred<Response>();
  const pendingB = deferred<Response>();
  mocks.get
    .mockReturnValueOnce(pendingA.promise)
    .mockReturnValueOnce(pendingB.promise);
  const a = useFileStore.getState().loadFiles('workspace-a');
  const b = useFileStore.getState().loadFiles('workspace-b', 'papers');
  pendingA.reject(new Error('A unavailable'));
  await a;
  expect(listing()).toMatchObject({ loading: false, error: 'A unavailable' });
  expect(listing('workspace-b', 'papers')).toMatchObject({
    loading: true,
    error: null,
  });
  expect(useFileStore.getState().loading).toBe(true);
  pendingB.resolve({ files: [file('paper.pdf')], currentPath: 'papers' });
  await b;
  expect(listing('workspace-b', 'papers')).toMatchObject({
    loading: false,
    error: null,
  });
  expect(listing().error).toBe('A unavailable');
});

test('a late directory response cannot replace a newer path or its error', async () => {
  const previous = deferred<Response>();
  mocks.get
    .mockReturnValueOnce(previous.promise)
    .mockResolvedValueOnce({ files: [file('new.md')], currentPath: 'new' });
  const first = useFileStore.getState().loadFiles('workspace-a', 'old');
  await useFileStore.getState().loadFiles('workspace-a', 'new');
  previous.resolve({ files: [file('old.md')], currentPath: 'old' });
  await first;
  expect(useFileStore.getState().currentPath['workspace-a']).toBe('new');
  expect(
    useFileStore.getState().files['workspace-a'].map((value) => value.name),
  ).toEqual(['new.md']);
  expect(listing('workspace-a', 'new')).toMatchObject({
    loading: false,
    error: null,
  });
});

test('a late same-directory failure cannot replace a successful newer refresh', async () => {
  const previous = deferred<Response>();
  mocks.get
    .mockReturnValueOnce(previous.promise)
    .mockResolvedValueOnce({ files: [file('latest.md')], currentPath: '' });
  const first = useFileStore.getState().loadFiles('workspace-a');
  await useFileStore.getState().loadFiles('workspace-a');
  previous.reject(new Error('Old failure'));
  await first;
  expect(listing()).toMatchObject({ loading: false, error: null });
  expect(
    useFileStore.getState().files['workspace-a'].map((value) => value.name),
  ).toEqual(['latest.md']);
});

test('switching account clears cached listings and fences old receipts even after switching back', async () => {
  const previous = deferred<Response>();
  mocks.get.mockReturnValueOnce(previous.promise);
  const first = useFileStore.getState().loadFiles('workspace-a');
  useAuthStore.setState({ user: user('owner-b') });
  expect(useFileStore.getState().listings).toEqual({});
  expect(useFileStore.getState().files).toEqual({});
  useAuthStore.setState({ user: user('owner-a') });
  mocks.get.mockResolvedValueOnce({
    files: [file('current.md')],
    currentPath: '',
  });
  await useFileStore.getState().loadFiles('workspace-a');
  previous.resolve({ files: [file('private-old.md')], currentPath: '' });
  await first;
  expect(
    useFileStore.getState().files['workspace-a'].map((value) => value.name),
  ).toEqual(['current.md']);
  expect(listing()).toMatchObject({
    ownerId: 'owner-a',
    loading: false,
    error: null,
  });
});

test('a caller leaving during a read settles loading without publishing stale entries', async () => {
  const pending = deferred<Response>();
  let visible = true;
  mocks.get.mockReturnValueOnce(pending.promise);
  const read = useFileStore
    .getState()
    .loadFiles('workspace-a', '', () => visible);
  visible = false;
  pending.resolve({ files: [file('not-current.md')], currentPath: '' });
  await read;
  expect(useFileStore.getState().files['workspace-a']).toBeUndefined();
  expect(listing()).toMatchObject({ loading: false, error: null });
});
