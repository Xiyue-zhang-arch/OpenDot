import { extractErrorMessage } from '../utils/error';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  CheckCircle2,
  Home,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
  ArrowUpRight,
  BookOpen,
  Camera,
  ChevronDown,
  Clock3,
  FlaskConical,
  Lightbulb,
  Plug,
  Power,
  ShieldCheck,
  SlidersHorizontal,
  Thermometer,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { WorkspaceSummary } from '../features/workspace-memory/model';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import '../styles/smart-home.css';

type ProviderKind = 'mock' | 'mcp' | 'home_assistant' | 'xiaomi';
type GrantMode = 'read' | 'control';
type ApprovalMode = 'auto' | 'confirm' | 'deny';

interface Provider {
  id: string;
  name: string;
  provider_type: ProviderKind;
  enabled: boolean;
  config: Record<string, unknown>;
  has_secret: boolean;
  connection?: {
    authState: 'configured' | 'not_configured';
    deviceCount: number;
    lastSyncedAt: string | null;
  };
}

interface Device {
  id: string;
  name: string;
  room: string | null;
  device_type: string;
  capabilities: string[];
  state: Record<string, unknown>;
  online: boolean;
  risk_level: string;
  provider_id: string;
}

interface Grant {
  id: string;
  workspace_jid: string;
  mode: GrantMode;
  approval_mode: ApprovalMode;
  device_ids: string[];
}

interface Command {
  id: string;
  device_id: string;
  capability: string;
  requested_value: unknown;
  status: string;
  created_at: string;
  error: string | null;
}

interface SmartHomeStatus {
  providers: Provider[];
  devices: Device[];
  grants: Grant[];
  recentCommands: Command[];
  pendingApprovals: number;
}

interface XiaomiLoginState {
  status: 'idle' | 'pending' | 'success' | 'error';
  message: string;
  qrUrl: string | null;
}

const EMPTY_XIAOMI_LOGIN: XiaomiLoginState = {
  status: 'idle',
  message: '',
  qrUrl: null,
};

const EMPTY_STATUS: SmartHomeStatus = {
  providers: [],
  devices: [],
  grants: [],
  recentCommands: [],
  pendingApprovals: 0,
};

function providerLabel(provider: Provider) {
  if (provider.config.adapter === 'xiaomi') return '米家';
  if (provider.provider_type === 'mock') return '模拟设备';
  if (provider.provider_type === 'mcp') return 'MCP';
  return 'Home Assistant';
}

function isXiaomiProvider(provider: Provider) {
  return provider.config.adapter === 'xiaomi';
}

function formatSyncTime(value: string | null | undefined) {
  if (!value) return '暂无记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '暂无记录'
    : date.toLocaleString('zh-CN');
}

function XiaomiLoginPanel({
  login,
  busy,
  onStart,
}: {
  login: XiaomiLoginState;
  busy: boolean;
  onStart: () => void;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <p className="text-sm text-muted-foreground">
        通过内部米家 MIoT
        适配器同步设备。设备类型和能力由米家规格动态决定，不绑定特定型号。
      </p>
      <Button type="button" variant="outline" onClick={onStart} disabled={busy}>
        {busy
          ? '正在生成二维码…'
          : login.status === 'pending'
            ? '重新生成二维码'
            : login.status === 'success'
              ? '重新登录米家'
              : '登录米家'}
      </Button>
      {login.qrUrl && (
        <a
          href={login.qrUrl}
          target="_blank"
          rel="noreferrer"
          className="block"
        >
          <img
            src={login.qrUrl}
            alt="米家登录二维码"
            className="mx-auto h-56 w-56 rounded-md bg-white p-2"
          />
        </a>
      )}
      {login.message && (
        <p
          className={
            login.status === 'success'
              ? 'text-sm text-emerald-600'
              : login.status === 'error'
                ? 'text-sm text-destructive'
                : 'text-sm text-muted-foreground'
          }
        >
          {login.message}
        </p>
      )}
      {login.status === 'pending' && (
        <p className="text-xs text-muted-foreground">
          请使用米家 App 扫描二维码，登录成功后即可同步设备。
        </p>
      )}
    </div>
  );
}

function deviceTypeLabel(type: string) {
  return (
    {
      light: '灯',
      switch: '开关',
      climate: '空调',
      fan: '风扇',
      cover: '窗帘',
      camera: '摄像头',
      sensor: '传感器',
      scene: '场景',
      other: '其他',
    }[type] ?? type
  );
}

function StatusPill({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  return (
    <span className={`home-status-pill home-status-pill--${tone}`}>
      {children}
    </span>
  );
}

function DeviceIcon({ type }: { type: string }) {
  const Icon =
    type === 'light'
      ? Lightbulb
      : type === 'climate'
        ? Thermometer
        : type === 'camera'
          ? Camera
          : type === 'switch'
            ? Power
            : Home;
  return <Icon size={21} aria-hidden="true" />;
}

const CAPABILITY_LABELS: Record<string, string> = {
  power: '电源',
  brightness: '亮度',
  target_temperature: '目标温度',
  temperature: '温度',
  fan_speed: '风速',
  position: '开合位置',
  privacy_mode: '隐私模式',
  snapshot: '画面快照',
  ptz: '云台',
  motion_event: '移动检测',
  person_event: '人形检测',
};
const COMMAND_LABELS: Record<string, string> = {
  completed: '已完成',
  succeeded: '已完成',
  pending_approval: '待审批',
  uncertain: '结果待核对',
  failed: '执行失败',
  denied: '已拒绝',
  rejected: '已拒绝',
  running: '执行中',
  dispatching: '执行中',
  pending: '待执行',
  queued: '排队中',
  cancelled: '已取消',
};
function commandTone(
  status: string,
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'completed' || status === 'succeeded') return 'success';
  if (status === 'pending_approval' || status === 'uncertain') return 'warning';
  return status === 'failed' ? 'danger' : 'neutral';
}
function stateSummary(device: Device) {
  const state = device.state;
  const parts: string[] = [];
  if (typeof state.power === 'boolean')
    parts.push(state.power ? '已开启' : '已关闭');
  else if (state.power === 'on' || state.power === 'off')
    parts.push(state.power === 'on' ? '已开启' : '已关闭');
  if (typeof state.brightness === 'number')
    parts.push(`亮度 ${state.brightness}%`);
  if (typeof state.target_temperature === 'number')
    parts.push(`目标 ${state.target_temperature}°C`);
  else if (typeof state.temperature === 'number')
    parts.push(`${state.temperature}°C`);
  if (typeof state.position === 'number') parts.push(`开合 ${state.position}%`);
  if (typeof state.privacy_mode === 'boolean')
    parts.push(state.privacy_mode ? '隐私模式已开启' : '隐私模式已关闭');
  if (typeof state.locked === 'boolean')
    parts.push(state.locked ? '已上锁' : '未上锁');
  return (
    parts.join(' · ') ||
    (Object.keys(state).length ? '状态已同步' : '等待同步设备状态')
  );
}

export function SmartHomePage() {
  const [status, setStatus] = useState<SmartHomeStatus>(EMPTY_STATUS);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [kind, setKind] = useState<ProviderKind>('xiaomi');
  const [name, setName] = useState('米家');
  const [serverId, setServerId] = useState('xiaomi-home');
  const [dialect, setDialect] = useState('xiaomi_home_mcp');
  const [baseUrl, setBaseUrl] = useState('http://localhost:8123');
  const [accessToken, setAccessToken] = useState('');
  const [domains, setDomains] = useState(
    'light,switch,climate,fan,cover,camera,sensor,scene',
  );
  const [grantWorkspace, setGrantWorkspace] = useState('');
  const [grantMode, setGrantMode] = useState<GrantMode>('control');
  const [grantApproval, setGrantApproval] = useState<ApprovalMode>('confirm');
  const [xiaomiLogin, setXiaomiLogin] =
    useState<XiaomiLoginState>(EMPTY_XIAOMI_LOGIN);
  const [xiaomiLoginBusy, setXiaomiLoginBusy] = useState(false);
  const [xiaomiReloginOpen, setXiaomiReloginOpen] = useState(false);
  const [xiaomiReloginProvider, setXiaomiReloginProvider] =
    useState<Provider | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [remoteStatus, workspaceResponse] = await Promise.all([
        api.get<SmartHomeStatus>('/api/smart-home/status'),
        api.get<{ workspaces: WorkspaceSummary[] }>('/api/workspaces'),
      ]);
      setStatus(remoteStatus);
      const active = workspaceResponse.workspaces.filter(
        (workspace) => workspace.status === 'active',
      );
      setWorkspaces(active);
      setGrantWorkspace((current) => {
        if (current && active.some((workspace) => workspace.jid === current))
          return current;
        return (
          active.find((workspace) => workspace.is_home)?.jid ??
          active[0]?.jid ??
          ''
        );
      });
    } catch (error) {
      setLoadError(extractErrorMessage(error, '请求失败'));
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const loginVisible = (dialogOpen && kind === 'xiaomi') || xiaomiReloginOpen;
    if (!loginVisible || xiaomiLogin.status !== 'pending') return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void api
        .get<XiaomiLoginState>('/api/smart-home/xiaomi/login/status')
        .then((next) => {
          if (!cancelled) {
            setXiaomiLogin((current) => ({
              ...current,
              ...next,
              qrUrl:
                next.status === 'success' || next.status === 'error'
                  ? null
                  : (next.qrUrl ?? current.qrUrl),
            }));
          }
        })
        .catch((error) => {
          if (!cancelled) {
            setXiaomiLogin((current) => ({
              ...current,
              status: 'error',
              message: extractErrorMessage(error, '请求失败'),
            }));
          }
        });
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [dialogOpen, kind, xiaomiLogin.status, xiaomiReloginOpen]);

  const startXiaomiLogin = async () => {
    setXiaomiLoginBusy(true);
    try {
      const next = await api.post<XiaomiLoginState>(
        '/api/smart-home/xiaomi/login/start',
        {},
        40_000,
      );
      setXiaomiLogin(next);
    } catch (error) {
      setXiaomiLogin({
        status: 'error',
        message: extractErrorMessage(error, '请求失败'),
        qrUrl: null,
      });
    } finally {
      setXiaomiLoginBusy(false);
    }
  };

  const openXiaomiRelogin = (provider: Provider) => {
    setXiaomiReloginProvider(provider);
    setXiaomiLogin(EMPTY_XIAOMI_LOGIN);
    setXiaomiReloginOpen(true);
  };

  const testXiaomiProvider = async (provider: Provider) => {
    setBusy(`test:${provider.id}`);
    try {
      const result = await api.post<{
        status: string;
        connected: boolean;
        homeCount: number;
        deviceCount: number;
        error?: string;
      }>('/api/smart-home/xiaomi/test', {}, 40_000);
      if (result.status === 'connected_with_devices') {
        toast.success(
          `米家连接正常：${result.homeCount} 个家庭，${result.deviceCount} 台设备`,
        );
      } else if (result.status === 'connected_no_devices') {
        toast.info('米家账号已连接，当前账号下未发现可同步设备');
      } else if (result.status === 'not_authenticated') {
        toast.error('米家尚未登录，请点击“重新登录”');
      } else if (result.status === 'not_configured') {
        toast.error('当前环境未配置米家 MCP');
      } else {
        toast.error(result.error || '米家连接测试失败');
      }
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const providerNames = useMemo(
    () =>
      new Map(status.providers.map((provider) => [provider.id, provider.name])),
    [status.providers],
  );
  const openConnection = (next?: ProviderKind) => {
    if (next) {
      setKind(next);
      setName(
        next === 'xiaomi'
          ? '米家'
          : next === 'home_assistant'
            ? 'Home Assistant'
            : next === 'mock'
              ? '模拟设备'
              : 'MCP',
      );
      setXiaomiLogin(EMPTY_XIAOMI_LOGIN);
    }
    setDialogOpen(true);
  };
  const goToSection = (id: string) =>
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    });
  const workspaceNames = useMemo(
    () =>
      new Map(workspaces.map((workspace) => [workspace.jid, workspace.name])),
    [workspaces],
  );

  const createProvider = async () => {
    if (!name.trim()) {
      toast.error('请输入名称');
      return;
    }
    setBusy('create');
    try {
      const config: Record<string, unknown> =
        kind === 'mcp'
          ? {
              serverId: serverId.trim(),
              dialect,
              tools: {
                list:
                  dialect === 'xiaomi_home_mcp'
                    ? 'get_devices'
                    : 'home_list_devices',
                get:
                  dialect === 'xiaomi_home_mcp'
                    ? 'get_device_status'
                    : 'home_get_state',
                set:
                  dialect === 'xiaomi_home_mcp'
                    ? 'control_device'
                    : 'home_set_state',
                scene: 'home_run_scene',
                events: 'home_get_events',
              },
            }
          : kind === 'home_assistant'
            ? {
                baseUrl: baseUrl.trim(),
                domains: domains
                  .split(',')
                  .map((item) => item.trim())
                  .filter(Boolean),
              }
            : {};
      const secret =
        kind === 'home_assistant' && accessToken.trim()
          ? { accessToken: accessToken.trim() }
          : {};
      const result = await api.post<{
        provider: Provider;
        reused?: boolean;
        syncError?: string;
      }>('/api/smart-home/providers', {
        kind,
        name: name.trim(),
        config,
        secret,
      });
      if (result.syncError) {
        toast.warning(
          `${result.reused ? '连接已更新' : '连接已创建'}，但同步失败：${result.syncError}`,
        );
      } else {
        toast.success(
          result.reused ? '米家连接已更新并同步' : '智能家居连接已创建',
        );
      }
      setDialogOpen(false);
      setAccessToken('');
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const syncProvider = async (provider: Provider) => {
    setBusy(`sync:${provider.id}`);
    try {
      const result = await api.post<{ devices: Device[] }>(
        `/api/smart-home/providers/${encodeURIComponent(provider.id)}/sync`,
        {},
        60_000,
      );
      toast.success(`同步完成，共 ${result.devices.length} 台设备`);
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const toggleProvider = async (provider: Provider, enabled: boolean) => {
    setBusy(`toggle:${provider.id}`);
    try {
      await api.patch(
        `/api/smart-home/providers/${encodeURIComponent(provider.id)}`,
        {
          enabled,
        },
      );
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const deleteProvider = async (provider: Provider) => {
    if (!window.confirm(`删除“${provider.name}”及其设备？`)) return;
    setBusy(`delete:${provider.id}`);
    try {
      await api.delete(
        `/api/smart-home/providers/${encodeURIComponent(provider.id)}`,
      );
      toast.success('连接已删除');
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const saveGrant = async () => {
    if (!grantWorkspace) {
      toast.error('请选择工作区');
      return;
    }
    setBusy('grant');
    try {
      await api.put('/api/smart-home/grants', {
        workspaceJid: grantWorkspace,
        mode: grantMode,
        approvalMode: grantApproval,
      });
      toast.success('工作区授权已保存');
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const deleteGrant = async (grant: Grant) => {
    setBusy(`grant:${grant.id}`);
    try {
      await api.delete(
        `/api/smart-home/grants/${encodeURIComponent(grant.id)}`,
      );
      toast.success('授权已撤销');
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  const decide = async (command: Command, action: 'approve' | 'deny') => {
    setBusy(`${action}:${command.id}`);
    try {
      await api.post(
        `/api/smart-home/commands/${encodeURIComponent(command.id)}/${action}`,
        {},
      );
      toast.success(action === 'approve' ? '操作已批准' : '操作已拒绝');
      await load();
    } catch (error) {
      toast.error(extractErrorMessage(error, '请求失败'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="smart-home-page">
      <div className="smart-home-content" aria-busy={loading}>
        <header className="home-page-heading">
          <div className="home-heading-copy">
            <p className="home-eyebrow">
              <Home size={14} aria-hidden="true" /> SMART HOME
            </p>
            <h1>智能家居统一控制</h1>
            <p className="home-page-description">
              连接米家、Home Assistant 与更多设备，让 Dot
              在你的授权范围内照看日常。
            </p>
            <div className="home-overview" aria-label="智能家居概况">
              <span>
                <i className="home-meta-dot" />
                {loading || loadError ? '—' : status.providers.length} 个连接
              </span>
              <span>
                {loading || loadError ? '—' : status.devices.length} 台设备
              </span>
              <button
                type="button"
                onClick={() => goToSection('home-approvals')}
                disabled={!status.pendingApprovals}
              >
                {loading || loadError ? '—' : status.pendingApprovals} 项待审批
              </button>
            </div>
          </div>
          <div className="home-heading-actions">
            <Button
              variant="outline"
              onClick={() => goToSection('home-devices')}
            >
              <Lightbulb size={16} />
              设备总览
            </Button>
            <Button
              variant="outline"
              onClick={() => goToSection('home-activity')}
            >
              <Clock3 size={16} />
              操作记录
            </Button>
            <Button onClick={() => openConnection()}>
              <Plus size={17} />
              添加连接
            </Button>
          </div>
        </header>

        {loadError && (
          <div className="home-load-error" role="alert">
            <ShieldAlert size={18} />
            <div>
              <strong>暂时无法更新智能家居状态</strong>
              <p>{loadError}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              重试
            </Button>
          </div>
        )}

        <section
          className="home-section"
          aria-labelledby="home-connections-title"
        >
          <div className="home-section-heading">
            <h2 id="home-connections-title">
              我的连接 <span>{status.providers.length}</span>
            </h2>
            <div className="home-section-links">
              <Link to="/capabilities/smart-home/help">
                <BookOpen size={15} />
                接入指南
                <ArrowUpRight size={13} />
              </Link>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
              >
                <RefreshCw
                  size={14}
                  className={loading ? 'animate-spin' : ''}
                />
                {loading ? '正在刷新' : '刷新状态'}
              </button>
            </div>
          </div>
          <div className="home-provider-grid">
            {loading && status.providers.length === 0 ? (
              <>
                <div className="home-provider-card home-skeleton" />
                <div className="home-provider-card home-skeleton" />
              </>
            ) : status.providers.length === 0 ? (
              <>
                <article className="home-provider-card home-provider-option">
                  <div className="home-provider-top">
                    <span className="home-provider-icon">
                      <Home size={23} />
                    </span>
                    <StatusPill>未连接</StatusPill>
                  </div>
                  <h3>米家智能家居</h3>
                  <p>扫码连接米家账号，统一查看家中的灯光、空调与更多设备。</p>
                  <Button
                    variant="outline"
                    onClick={() => openConnection('xiaomi')}
                  >
                    连接米家
                    <ArrowUpRight size={15} />
                  </Button>
                </article>
                <article className="home-provider-card home-provider-option">
                  <div className="home-provider-top">
                    <span className="home-provider-icon">
                      <Plug size={23} />
                    </span>
                    <StatusPill>未连接</StatusPill>
                  </div>
                  <h3>Home Assistant 家庭中枢</h3>
                  <p>连接已有的家庭中枢，在同一处管理不同品牌的智能设备。</p>
                  <Button
                    variant="outline"
                    onClick={() => openConnection('home_assistant')}
                  >
                    连接 Home Assistant
                    <ArrowUpRight size={15} />
                  </Button>
                </article>
              </>
            ) : (
              status.providers.map((provider) => {
                const count = status.devices.filter(
                  (device) => device.provider_id === provider.id,
                ).length;
                const configured =
                  !isXiaomiProvider(provider) ||
                  provider.connection?.authState === 'configured';
                const synced = !!provider.connection?.lastSyncedAt || count > 0;
                const label = !provider.enabled
                  ? '已停用'
                  : !configured
                    ? '待登录'
                    : synced
                      ? '已同步'
                      : '待同步';
                return (
                  <article className="home-provider-card" key={provider.id}>
                    <div className="home-provider-top">
                      <div className="home-provider-title">
                        <span className="home-provider-icon">
                          {isXiaomiProvider(provider) ? (
                            <Home size={21} />
                          ) : (
                            <Plug size={21} />
                          )}
                        </span>
                        <div>
                          <h3>{provider.name}</h3>
                          <p>{providerLabel(provider)}</p>
                        </div>
                      </div>
                      <StatusPill
                        tone={
                          provider.enabled && configured && synced
                            ? 'success'
                            : !configured
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {label}
                      </StatusPill>
                    </div>
                    <p className="home-provider-description">
                      {isXiaomiProvider(provider)
                        ? '米家设备集中管理，账号授权独立保存。'
                        : provider.provider_type === 'home_assistant'
                          ? '通过家庭中枢连接设备，访问凭据加密保存。'
                          : provider.provider_type === 'mock'
                            ? '用于体验查询、授权和审批流程的模拟设备。'
                            : '通过已配置的 MCP 服务连接外部设备。'}
                    </p>
                    <p className="home-provider-meta">
                      已同步 {count} 台设备
                      <span>
                        最近同步：
                        {formatSyncTime(provider.connection?.lastSyncedAt)}
                      </span>
                    </p>
                    {isXiaomiProvider(provider) && count === 0 && (
                      <p className="home-provider-notice">
                        {configured
                          ? '账号授权已保存，当前尚未发现设备。'
                          : '请先登录米家账号，再同步设备。'}
                      </p>
                    )}
                    <div className="home-provider-footer">
                      <div className="home-provider-controls">
                        {isXiaomiProvider(provider) && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void testXiaomiProvider(provider)}
                              disabled={busy !== null || !provider.enabled}
                            >
                              <Link2 size={14} />
                              {busy === `test:${provider.id}`
                                ? '测试中…'
                                : '测试连接'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openXiaomiRelogin(provider)}
                              disabled={busy !== null}
                            >
                              重新登录
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void syncProvider(provider)}
                          disabled={busy !== null || !provider.enabled}
                        >
                          <RefreshCw
                            size={14}
                            className={
                              busy === `sync:${provider.id}`
                                ? 'animate-spin'
                                : ''
                            }
                          />
                          {busy === `sync:${provider.id}`
                            ? '同步中…'
                            : '同步设备'}
                        </Button>
                        <button
                          type="button"
                          className="home-icon-button home-delete-button"
                          aria-label={`删除${provider.name}`}
                          onClick={() => void deleteProvider(provider)}
                          disabled={busy !== null}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <Switch
                        aria-label={`启用${provider.name}`}
                        checked={provider.enabled}
                        disabled={busy !== null}
                        onCheckedChange={(enabled) =>
                          void toggleProvider(provider, enabled)
                        }
                      />
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {status.providers.length === 0 && !loading && (
            <div className="home-onboarding-note">
              <span>
                <ShieldCheck size={17} />
                连接凭据加密保存，设备操作由你授权。
              </span>
              <button type="button" onClick={() => openConnection('mock')}>
                <FlaskConical size={15} />
                使用模拟设备体验
                <ArrowUpRight size={13} />
              </button>
            </div>
          )}
        </section>

        {status.pendingApprovals > 0 && (
          <section
            id="home-approvals"
            className="home-approvals"
            aria-labelledby="home-approvals-title"
          >
            <div className="home-section-heading">
              <h2 id="home-approvals-title">
                <ShieldAlert size={18} />
                等待你的确认 <span>{status.pendingApprovals}</span>
              </h2>
              <p>确认操作内容后，再决定是否执行。</p>
            </div>
            {status.recentCommands
              .filter((command) => command.status === 'pending_approval')
              .map((command) => (
                <div key={command.id} className="home-approval-row">
                  <div>
                    <h3>
                      {status.devices.find(
                        (device) => device.id === command.device_id,
                      )?.name ?? command.device_id}
                    </h3>
                    <p>
                      {CAPABILITY_LABELS[command.capability] ??
                        command.capability}{' '}
                      · 请求值：
                      <span className="home-approval-value">
                        {JSON.stringify(command.requested_value)}
                      </span>
                    </p>
                  </div>
                  <div className="home-approval-actions">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void decide(command, 'deny')}
                      disabled={busy !== null}
                    >
                      <XCircle size={15} />
                      拒绝
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => void decide(command, 'approve')}
                      disabled={busy !== null}
                    >
                      <CheckCircle2 size={15} />
                      批准操作
                    </Button>
                  </div>
                </div>
              ))}
          </section>
        )}

        <section
          id="home-devices"
          className="home-section"
          aria-labelledby="home-devices-title"
        >
          <div className="home-section-heading">
            <div>
              <h2 id="home-devices-title">
                房间与设备 <span>{status.devices.length}</span>
              </h2>
              <p>查看设备最近同步的状态，高风险操作需审批。</p>
            </div>
            <span className="home-section-meta">
              <i className="home-meta-dot" />
              {status.devices.filter((device) => device.online).length} 台在线
            </span>
          </div>
          {status.devices.length ? (
            <div className="home-device-grid">
              {status.devices.map((device) => (
                <article className="home-device-card" key={device.id}>
                  <div className="home-device-top">
                    <span className="home-device-room">
                      {device.room || '未分配房间'} ·{' '}
                      {providerNames.get(device.provider_id) ?? '未知连接'}
                    </span>
                    <StatusPill
                      tone={
                        device.risk_level === 'high' ? 'warning' : 'success'
                      }
                    >
                      {device.risk_level === 'high'
                        ? '高风险需审批'
                        : '常规设备'}
                    </StatusPill>
                  </div>
                  <div className="home-device-title">
                    <span
                      className={`home-device-icon${device.online ? '' : ' is-offline'}`}
                    >
                      <DeviceIcon type={device.device_type} />
                    </span>
                    <div>
                      <h3>{device.name}</h3>
                      <p>
                        <i
                          className={`home-meta-dot${device.online ? '' : ' is-offline'}`}
                        />
                        {device.online ? '在线' : '离线'}
                        <span> · {deviceTypeLabel(device.device_type)}</span>
                      </p>
                    </div>
                  </div>
                  <p className="home-device-state">
                    <span>最近状态</span>
                    <strong>{stateSummary(device)}</strong>
                  </p>
                  <details className="home-device-details">
                    <summary>
                      设备详情
                      <ChevronDown size={14} />
                    </summary>
                    <div className="home-device-detail-content">
                      <div className="home-capabilities">
                        {device.capabilities.map((capability) => (
                          <span key={capability}>
                            {CAPABILITY_LABELS[capability] ?? capability}
                          </span>
                        ))}
                      </div>
                      <p className="home-device-id">设备 ID：{device.id}</p>
                      <pre>{JSON.stringify(device.state, null, 2)}</pre>
                    </div>
                  </details>
                </article>
              ))}
            </div>
          ) : (
            <div className="home-empty-devices">
              <span className="home-empty-icon">
                <Lightbulb size={25} />
              </span>
              <div>
                <h3>设备就绪后，会出现在这里</h3>
                <p>添加连接并同步设备，即可按房间查看状态。</p>
              </div>
              <Button variant="outline" onClick={() => openConnection()}>
                <Plus size={15} />
                添加连接
              </Button>
            </div>
          )}
        </section>

        <section
          id="home-activity"
          className="home-section home-activity"
          aria-labelledby="home-activity-title"
        >
          <div className="home-section-heading">
            <div>
              <h2 id="home-activity-title">操作记录</h2>
              <p>每次请求的执行结果与审批状态，清晰可查。</p>
            </div>
            <span className="home-section-meta">
              <Clock3 size={14} />
              最近 {status.recentCommands.length} 条
            </span>
          </div>
          {!status.recentCommands.length ? (
            <div className="home-empty-activity">
              <Clock3 size={19} />
              <div>
                <h3>还没有操作记录</h3>
                <p>设备操作和审批结果会自动记录在这里。</p>
              </div>
            </div>
          ) : (
            <div className="home-command-list">
              {status.recentCommands.map((command) => (
                <div className="home-command-row" key={command.id}>
                  <span
                    className={`home-command-icon home-command-icon--${commandTone(command.status)}`}
                  >
                    {command.status === 'pending_approval' ||
                    command.status === 'uncertain' ? (
                      <ShieldAlert size={16} />
                    ) : (
                      <Power size={16} />
                    )}
                  </span>
                  <div className="home-command-copy">
                    <h3>
                      {status.devices.find(
                        (device) => device.id === command.device_id,
                      )?.name ?? command.device_id}
                      <span>
                        {CAPABILITY_LABELS[command.capability] ??
                          command.capability}
                      </span>
                    </h3>
                    <p>
                      {JSON.stringify(command.requested_value)}
                      {command.error ? ` · ${command.error}` : ''}
                    </p>
                  </div>
                  <StatusPill tone={commandTone(command.status)}>
                    {COMMAND_LABELS[command.status] ?? command.status}
                  </StatusPill>
                  <time
                    dateTime={command.created_at}
                    title={formatSyncTime(command.created_at)}
                  >
                    {Number.isNaN(new Date(command.created_at).getTime())
                      ? '—'
                      : new Date(command.created_at).toLocaleTimeString(
                          'zh-CN',
                          { hour: '2-digit', minute: '2-digit' },
                        )}
                  </time>
                </div>
              ))}
            </div>
          )}
        </section>

        <details className="home-workspace-settings">
          <summary>
            <span className="home-settings-icon">
              <SlidersHorizontal size={19} />
            </span>
            <span>
              <strong>工作区授权</strong>
              <small>设置哪些 Dot 可以访问设备，以及如何确认操作</small>
            </span>
            <span className="home-settings-count">
              {status.grants.length} 项授权
            </span>
            <ChevronDown size={17} />
          </summary>
          <div className="home-settings-content">
            <Card>
              <CardContent className="grid gap-4 p-5 md:grid-cols-4">
                <label className="space-y-1.5 md:col-span-2">
                  <Label>工作区</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={grantWorkspace}
                    onChange={(event) => setGrantWorkspace(event.target.value)}
                  >
                    <option value="">选择工作区</option>
                    {workspaces.map((workspace) => (
                      <option key={workspace.jid} value={workspace.jid}>
                        {workspace.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <Label>权限</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={grantMode}
                    onChange={(event) =>
                      setGrantMode(event.target.value as GrantMode)
                    }
                  >
                    <option value="read">只读</option>
                    <option value="control">查询与控制</option>
                  </select>
                </label>
                <label className="space-y-1.5">
                  <Label>审批</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={grantApproval}
                    onChange={(event) =>
                      setGrantApproval(event.target.value as ApprovalMode)
                    }
                  >
                    <option value="auto">自动执行</option>
                    <option value="confirm">高风险/控制前确认</option>
                    <option value="deny">禁止控制</option>
                  </select>
                </label>
                <div className="md:col-span-4">
                  <Button
                    onClick={() => void saveGrant()}
                    disabled={busy !== null}
                  >
                    保存工作区授权
                  </Button>
                </div>
              </CardContent>
            </Card>
            <div className="space-y-2">
              {status.grants.map((grant) => (
                <div
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      {workspaceNames.get(grant.workspace_jid) ??
                        grant.workspace_jid}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {grant.mode === 'control' ? '查询与控制' : '只读'} ·
                      审批策略：
                      {grant.approval_mode === 'auto'
                        ? '自动'
                        : grant.approval_mode === 'confirm'
                          ? '确认'
                          : '禁止'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void deleteGrant(grant)}
                    disabled={busy !== null}
                  >
                    撤销
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </details>
        <footer className="home-page-footer">
          <ShieldCheck size={14} />
          <span>操作遵循工作区授权与审批设置</span>
          <Link to="/capabilities/smart-home/help">
            查看接入说明
            <ArrowUpRight size={13} />
          </Link>
        </footer>
      </div>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>添加智能家居连接</DialogTitle>
            <DialogDescription>
              米家可直接扫码登录；其他外部 Provider 使用 MCP，Home Assistant
              可使用长期访问令牌。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <label className="space-y-1.5">
              <Label>类型</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as ProviderKind;
                  setKind(next);
                  setXiaomiLogin(EMPTY_XIAOMI_LOGIN);
                  setName(
                    next === 'mock'
                      ? '模拟设备'
                      : next === 'mcp'
                        ? 'MCP'
                        : next === 'xiaomi'
                          ? '米家'
                          : 'Home Assistant',
                  );
                }}
              >
                <option value="mock">模拟设备（用于验证对话控制）</option>
                <option value="xiaomi">米家（通用 MIoT）</option>
                <option value="mcp">MCP（其他外部 Provider）</option>
                <option value="home_assistant">Home Assistant</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <Label>名称</Label>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>

            {kind === 'mcp' && (
              <>
                <label className="space-y-1.5">
                  <Label>MCP Server ID</Label>
                  <Input
                    value={serverId}
                    onChange={(event) => setServerId(event.target.value)}
                    placeholder="xiaomi-home"
                  />
                  <p className="text-xs text-muted-foreground">
                    这是「能力库 → MCP」中的用户 MCP ID。
                  </p>
                </label>
                <label className="space-y-1.5">
                  <Label>协议</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={dialect}
                    onChange={(event) => setDialect(event.target.value)}
                  >
                    <option value="xiaomi_home_mcp">xiaomi-home-mcp</option>
                    <option value="generic">通用 home.* MCP</option>
                  </select>
                </label>
              </>
            )}

            {kind === 'home_assistant' && (
              <>
                <label className="space-y-1.5">
                  <Label>Home Assistant 地址</Label>
                  <Input
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    placeholder="http://localhost:8123"
                  />
                </label>
                <label className="space-y-1.5">
                  <Label>长期访问令牌</Label>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={accessToken}
                    onChange={(event) => setAccessToken(event.target.value)}
                  />
                </label>
                <label className="space-y-1.5">
                  <Label>实体域</Label>
                  <Input
                    value={domains}
                    onChange={(event) => setDomains(event.target.value)}
                  />
                </label>
              </>
            )}

            {kind === 'xiaomi' && (
              <XiaomiLoginPanel
                login={xiaomiLogin}
                busy={xiaomiLoginBusy}
                onStart={() => void startXiaomiLogin()}
              />
            )}

            {kind === 'mock' && (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                会创建测试灯、测试空调和测试开关，用于验证 Dot
                的查询、控制、审批和状态回读。
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={busy !== null}
            >
              取消
            </Button>
            <Button
              onClick={() => void createProvider()}
              disabled={busy !== null}
            >
              {busy === 'create' ? '创建中…' : '创建连接'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={xiaomiReloginOpen}
        onOpenChange={(open) => {
          setXiaomiReloginOpen(open);
          if (!open) setXiaomiReloginProvider(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>重新登录米家</DialogTitle>
            <DialogDescription>
              为“{xiaomiReloginProvider?.name ?? '米家'}
              ”更新米家授权。现有设备和工作区授权不会被删除。
            </DialogDescription>
          </DialogHeader>
          <XiaomiLoginPanel
            login={xiaomiLogin}
            busy={xiaomiLoginBusy}
            onStart={() => void startXiaomiLogin()}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setXiaomiReloginOpen(false)}
            >
              关闭
            </Button>
            <Button
              onClick={() => {
                setXiaomiReloginOpen(false);
                if (xiaomiReloginProvider)
                  void syncProvider(xiaomiReloginProvider);
              }}
              disabled={xiaomiLogin.status !== 'success' || busy !== null}
            >
              登录成功并同步
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
