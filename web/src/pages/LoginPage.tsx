import { appIconUrl } from '../utils/brand';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Github, Loader2, Sparkles } from 'lucide-react';
import { ProductOverview } from '../components/landing/ProductOverview';
import { useAuthStore } from '../stores/auth';
import { LogoLoading } from '../components/common/LogoLoading';
import { api } from '../api/client';
import { extractErrorMessage } from '../utils/error';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  exactTextInputProps,
  usernameInputProps,
} from '../utils/identity-input';

interface RegisterStatus {
  allowRegistration: boolean;
  requireInviteCode: boolean;
}

type Tab = 'login' | 'register';

export function LoginPage() {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(
    searchParams.get('tab') === 'register' ? 'register' : 'login',
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const initialized = useAuthStore((state) => state.initialized);
  const checkStatus = useAuthStore((state) => state.checkStatus);

  // Login fields
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regInviteCode, setRegInviteCode] = useState('');

  useEffect(() => {
    if (initialized === null) {
      checkStatus();
    } else if (initialized === false) {
      navigate('/setup', { replace: true });
    }
  }, [initialized, checkStatus, navigate]);

  const [regStatus, setRegStatus] = useState<RegisterStatus>({
    allowRegistration: true,
    requireInviteCode: true,
  });

  useEffect(() => {
    api
      .get<RegisterStatus>('/api/auth/register/status')
      .then((data) => setRegStatus(data))
      .catch(() => {
        setRegStatus({ allowRegistration: true, requireInviteCode: true });
      });
  }, []);

  const switchTab = (t: Tab) => {
    setTab(t);
    setError('');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await login(loginUsername, loginPassword);
      const state = useAuthStore.getState();
      if (state.user?.role === 'admin' && state.setupStatus?.needsSetup) {
        navigate('/setup/providers');
        return;
      }
      const mustChange = useAuthStore.getState().user?.must_change_password;
      navigate(mustChange ? '/settings' : '/bots');
    } catch (err) {
      setError(extractErrorMessage(err) || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!/^[a-zA-Z0-9_]{3,32}$/.test(regUsername)) {
      setError('用户名须为 3-32 位字母、数字或下划线');
      return;
    }
    if (regPassword.length < 8) {
      setError('密码长度不能少于 8 位');
      return;
    }
    if (regPassword.length > 128) {
      setError('密码长度不能超过 128 位');
      return;
    }

    setLoading(true);
    try {
      const payload: {
        username: string;
        password: string;
        display_name?: string;
        invite_code?: string;
      } = {
        username: regUsername,
        password: regPassword,
        display_name: regDisplayName || undefined,
      };
      if (regStatus.requireInviteCode || regInviteCode.trim()) {
        payload.invite_code = regInviteCode;
      }
      await register(payload);
      const state = useAuthStore.getState();
      if (state.user?.role === 'admin' && state.setupStatus?.needsSetup) {
        navigate('/setup/providers');
        return;
      }
      const mustChange = useAuthStore.getState().user?.must_change_password;
      navigate(mustChange ? '/settings' : '/setup/channels');
    } catch (err) {
      setError(extractErrorMessage(err) || '注册失败');
    } finally {
      setLoading(false);
    }
  };

  if (initialized !== true) {
    return <LogoLoading full />;
  }

  const openSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'start',
    });
  };

  return (
    <div className="landing-page">
      <header className="landing-header">
        <div className="landing-nav">
          <a
            className="landing-brand"
            href="https://github.com/Xiyue-zhang-arch/OpenDot"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="OpenDot 开源项目"
          >
            <img src={appIconUrl} alt="" />
            <span>OpenDot</span>
            <span className="landing-brand-caption">个人 AI 工作台</span>
          </a>
          <nav className="landing-nav-links" aria-label="产品导航">
            <button type="button" onClick={() => openSection('capabilities')}>
              产品能力
            </button>
            <button type="button" onClick={() => openSection('scenarios')}>
              使用场景
            </button>
          </nav>
          <div className="landing-nav-actions">
            <a
              className="landing-github"
              href="https://github.com/Xiyue-zhang-arch/OpenDot"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Github size={17} />
              <span>GitHub</span>
            </a>
            <Button type="button" onClick={() => openSection('account')}>
              进入工作台
              <ArrowRight size={15} />
            </Button>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="landing-heading">
          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <div className="landing-badge">
                <Sparkles size={14} />
                <span>你的 AI 助手，也可以成为你的团队</span>
              </div>
              <h1 id="landing-heading">
                把想法交给 AI，
                <br />
                <span className="landing-emphasis">把时间留给自己。</span>
              </h1>
              <p className="landing-hero-description">
                对话、文件、工具和多位助手，在同一个工作台里协作。
                <br className="landing-desktop-break" />
                由你掌握每一步进展与授权。
              </p>
              <div className="landing-hero-actions">
                <Button
                  type="button"
                  size="lg"
                  onClick={() => openSection('account')}
                >
                  开始使用 OpenDot
                  <ArrowRight size={17} />
                </Button>
                <button
                  className="landing-text-action"
                  type="button"
                  onClick={() => openSection('scenarios')}
                >
                  看看它能做什么
                  <ArrowRight size={16} />
                </button>
              </div>
              <div className="landing-assurances">
                {['自主部署', '多模型接入', '多渠道协作'].map((item) => (
                  <span key={item}>
                    <Check size={15} />
                    {item}
                  </span>
                ))}
              </div>
              <div className="landing-hero-note">
                <span className="landing-note-line" />
                <span>少一些重复操作，多一些专注创造。</span>
              </div>
            </div>

            <section
              className="landing-auth-surface"
              id="account"
              aria-labelledby="account-heading"
            >
              <div className="landing-auth-brand">
                <img src={appIconUrl} alt="" />
                <span>与 OpenDot 一起，开始今天的工作</span>
              </div>
              <h2 id="account-heading">
                {tab === 'login' ? '欢迎回来' : '创建你的账户'}
              </h2>
              <p className="landing-auth-description">
                {tab === 'login'
                  ? '登录你的工作台，继续上一次的灵感。'
                  : regStatus.requireInviteCode
                    ? '输入邀请码，开启你的 AI 工作台。'
                    : '让你的第一个 AI 助手准备就绪。'}
              </p>
              <div className="landing-auth-tabs" aria-label="账户操作">
                <button
                  type="button"
                  aria-pressed={tab === 'login'}
                  onClick={() => switchTab('login')}
                >
                  登录
                </button>
                {regStatus.allowRegistration && (
                  <button
                    type="button"
                    aria-pressed={tab === 'register'}
                    onClick={() => switchTab('register')}
                  >
                    注册
                  </button>
                )}
              </div>
              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 bg-error-bg border border-error/30 rounded-lg text-left"
                >
                  <p className="text-sm text-error">{error}</p>
                </div>
              )}

              {/* ── Login form ── */}
              {tab === 'login' && (
                <>
                  <form onSubmit={handleLogin} className="text-left">
                    <div className="mb-3 lg:mb-4">
                      <Label
                        htmlFor="login-username"
                        className="mb-1.5 text-sm"
                      >
                        用户名
                      </Label>
                      <Input
                        id="login-username"
                        name="username"
                        type="text"
                        {...usernameInputProps}
                        value={loginUsername}
                        onChange={(e) => setLoginUsername(e.target.value)}
                        placeholder="请输入用户名"
                        required
                        className="h-9 bg-background/50"
                      />
                    </div>

                    <div className="mb-5 lg:mb-6">
                      <Label
                        htmlFor="login-password"
                        className="mb-1.5 text-sm"
                      >
                        密码
                      </Label>
                      <Input
                        id="login-password"
                        name="password"
                        type="password"
                        {...exactTextInputProps}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="请输入密码"
                        required
                        className="h-9 bg-background/50"
                      />
                    </div>

                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full h-9"
                    >
                      {loading && <Loader2 className="size-4 animate-spin" />}
                      {loading ? '登录中...' : '登录'}
                    </Button>
                  </form>

                  {regStatus.allowRegistration && (
                    <p className="text-center text-sm text-muted-foreground mt-4">
                      {regStatus.requireInviteCode
                        ? '有邀请码？'
                        : '还没有账户？'}
                      <button
                        type="button"
                        onClick={() => switchTab('register')}
                        className="text-primary hover:text-primary/80 ml-1 font-medium"
                      >
                        去注册
                      </button>
                    </p>
                  )}
                </>
              )}

              {/* ── Register form ── */}
              {tab === 'register' && (
                <>
                  <form onSubmit={handleRegister} className="text-left">
                    {regStatus.requireInviteCode && (
                      <div className="mb-3">
                        <Label htmlFor="reg-invite" className="mb-1.5 text-sm">
                          邀请码
                        </Label>
                        <Input
                          id="reg-invite"
                          name="invite_code"
                          type="text"
                          {...exactTextInputProps}
                          autoComplete="off"
                          value={regInviteCode}
                          onChange={(e) => setRegInviteCode(e.target.value)}
                          placeholder="请输入邀请码"
                          required
                          autoFocus
                          className="h-9 bg-background/50 font-mono"
                        />
                      </div>
                    )}

                    <div className="mb-3">
                      <Label htmlFor="reg-username" className="mb-1.5 text-sm">
                        用户名
                      </Label>
                      <Input
                        id="reg-username"
                        name="username"
                        type="text"
                        {...usernameInputProps}
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="3-32 位字母、数字或下划线"
                        required
                        autoFocus={!regStatus.requireInviteCode}
                        className="h-9 bg-background/50"
                      />
                    </div>

                    <div className="mb-3">
                      <Label htmlFor="reg-display" className="mb-1.5 text-sm">
                        显示名称{' '}
                        <span className="text-muted-foreground font-normal">
                          (可选)
                        </span>
                      </Label>
                      <Input
                        id="reg-display"
                        type="text"
                        value={regDisplayName}
                        onChange={(e) => setRegDisplayName(e.target.value)}
                        placeholder="留空则使用用户名"
                        className="h-9 bg-background/50"
                      />
                    </div>

                    <div className="mb-5 lg:mb-6">
                      <Label htmlFor="reg-password" className="mb-1.5 text-sm">
                        密码
                      </Label>
                      <Input
                        id="reg-password"
                        name="password"
                        type="password"
                        {...exactTextInputProps}
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="至少 8 位"
                        required
                        className="h-9 bg-background/50"
                      />
                    </div>

                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full h-9"
                    >
                      {loading && <Loader2 className="size-4 animate-spin" />}
                      {loading ? '注册中...' : '注册'}
                    </Button>
                  </form>

                  <p className="text-center text-sm text-muted-foreground mt-4">
                    已有账户？
                    <button
                      type="button"
                      onClick={() => switchTab('login')}
                      className="text-primary hover:text-primary/80 ml-1 font-medium"
                    >
                      去登录
                    </button>
                  </p>
                </>
              )}
              <div className="landing-auth-note">
                <span />
                你的数据，保存在当前部署的服务中
              </div>
            </section>
          </div>
        </section>

        <div className="landing-channel-band" aria-label="支持的对话渠道">
          <span>在熟悉的地方，继续对话</span>
          <div>
            {[
              'Web',
              '飞书',
              'Telegram',
              '钉钉',
              'Discord',
              '微信',
              'QQ',
              'WhatsApp',
            ].map((channel) => (
              <span key={channel}>{channel}</span>
            ))}
          </div>
        </div>

        <ProductOverview />

        <section className="landing-bottom-cta" aria-label="开始使用">
          <div>
            <span className="landing-eyebrow">你的下一个想法，从这里开始</span>
            <h2>准备好认识你的 Dot 了吗？</h2>
          </div>
          <Button
            type="button"
            size="lg"
            onClick={() => openSection('account')}
          >
            进入工作台
            <ArrowRight size={17} />
          </Button>
        </section>
      </main>

      <footer className="landing-footer">
        <span>
          <img src={appIconUrl} alt="" />
          <strong>OpenDot</strong>
          <span>让 AI 融入你的工作日常</span>
        </span>
        <a
          href="https://github.com/Xiyue-zhang-arch/OpenDot"
          target="_blank"
          rel="noopener noreferrer"
        >
          开源 · 自主部署
          <ArrowRight size={14} />
        </a>
      </footer>
    </div>
  );
}
