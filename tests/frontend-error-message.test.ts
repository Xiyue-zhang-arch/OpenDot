import { describe, expect, test, vi, afterEach } from 'vitest';
import { extractErrorMessage } from '../web/src/utils/error';
import { getErrorMessage } from '../web/src/components/users/utils';
import { api } from '../web/src/api/client';
import { usePluginsStore } from '../web/src/stores/plugins';

afterEach(() => {
  vi.restoreAllMocks();
  usePluginsStore.setState({ marketplaces: [], loading: false, error: null });
});

describe('shared frontend error messages', () => {
  test.each([
    [new Error('网络中断'), undefined, '网络中断'],
    [
      { status: 403, message: '无权访问此工作区' },
      undefined,
      '无权访问此工作区',
    ],
    [{ message: '  服务不可用  ' }, '加载失败', '  服务不可用  '],
    [{ message: '  ' }, '加载失败', '加载失败'],
    [{ message: 503 }, '加载失败', '加载失败'],
    [null, '加载失败', '加载失败'],
    ['连接中断', undefined, '连接中断'],
    [new Error(''), undefined, ''],
    [new Error(''), '加载失败', '加载失败'],
  ])('extracts %o with fallback %o', (error, fallback, expected) => {
    expect(extractErrorMessage(error, fallback)).toBe(expected);
  });

  test('user management shares the same helper', () => {
    expect(getErrorMessage).toBe(extractErrorMessage);
  });

  test('plugin loading displays structured API errors and exits loading state', async () => {
    vi.spyOn(api, 'get').mockRejectedValue({
      status: 403,
      message: '没有插件管理权限',
    });
    await usePluginsStore.getState().loadPlugins();
    expect(usePluginsStore.getState()).toMatchObject({
      error: '没有插件管理权限',
      loading: false,
    });
  });

  test('plugin mutation keeps the original error for callers', async () => {
    const error = { status: 409, message: '插件配置已更新，请刷新' };
    vi.spyOn(api, 'patch').mockRejectedValue(error);
    await expect(
      usePluginsStore.getState().toggleEnabled('catalog/plugin', true),
    ).rejects.toBe(error);
    expect(usePluginsStore.getState().error).toBe(error.message);
  });
});
