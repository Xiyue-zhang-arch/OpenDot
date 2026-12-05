import { SHELL_VARIANT } from '../../features/rakazo-shell/flag';
import { SidebarSearch } from './SidebarSearch';
import { appIconUrl, productAppName } from '../../utils/brand';
import { useQuickBot } from '../agents/QuickBotDialog';
import { BOT_FIRST_HOME_ENABLED } from '../../utils/bot-first';
import { api } from '../../api/client';
import { wsManager } from '../../api/ws';
import { useState, useMemo, useEffect, useRef } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  PanelLeftClose,
  LogOut,
  Plus,
  UserCog,
  Settings,
  Search,
  MessageCircle,
  MessagesSquare,
  Users,
  Bell,
  Target,
} from 'lucide-react';
import { useChatStore } from '../../stores/chat';
import { useAuthStore } from '../../stores/auth';
import { useClearWorkspace } from '../../hooks/useClearWorkspace';
import { ConfirmDialog } from '@/components/common';
import { EmojiAvatar } from '../common/EmojiAvatar';
import { BotIdentityAvatar } from '../common/BotIdentityAvatar';
import { profileIdentity } from '../common/bot-avatar/product-state';
import { useAgentProfilesStore } from '../../stores/agent-profiles';
import { AdvancedNavigation } from './AdvancedNavigation';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { DeleteWorkspaceDialog } from '../chat/DeleteWorkspaceDialog';
import { SidebarSection } from './SidebarSection';
import { WorkspaceNavigationItem } from './WorkspaceNavigationItem';
import '../../styles/sidebar-sections.css';
import { CreateContainerDialog } from '../chat/CreateContainerDialog';
import { RenameDialog } from '../chat/RenameDialog';
import { SkeletonCardList } from '@/components/common/Skeletons';
import { cn } from '@/lib/utils';
import { productNavItems, productNavActive, workRailPath } from './nav-items';
import { useGoalsAvailability } from '../../stores/goals';
import { compareByLastActivity } from '../../utils/group-utils';

import { useDeleteWorkspace } from '../../hooks/useDeleteWorkspace';
import '../../styles/sidebar-polish.css';
import { SidebarNavigationLink } from './SidebarNavigationItem';
import { formatConversationTime } from '../../utils/conversation-time';

function ConversationTime({ timestamp }: { timestamp?: string }) {
  if (!timestamp) return null;
  const label = formatConversationTime(timestamp);
  return label ? (
    <time
      className="feishu-conversation-time"
      dateTime={timestamp}
      title={new Date(timestamp).toLocaleString()}
    >
      {label}
    </time>
  ) : null;
}

interface UnifiedSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mode?: 'standard' | 'conversations';
}

export function UnifiedSidebar({
  collapsed,
  onToggleCollapse,
  mode = 'standard',
}: UnifiedSidebarProps) {
  const conversationMode = mode === 'conversations';
  const quickBot = useQuickBot();
  const location = useLocation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const appearance = useAuthStore((s) => s.appearance);
  const profiles = useAgentProfilesStore((s) => s.profiles);
  const profilesLoading = useAgentProfilesStore((s) => s.loading);
  const profilesError = useAgentProfilesStore((s) => s.profilesError);
  const chief = profiles.find(
    (p) =>
      p.owner_user_id === user?.id && p.is_default && p.status === 'active',
  );
  const goalsEnabled = useGoalsAvailability((s) => s.enabled);
  const userInitial = (user?.display_name ||
    user?.username ||
    '?')[0].toUpperCase();

  const navItems = useMemo(
    () => productNavItems(goalsEnabled, chief?.name),
    [goalsEnabled, chief?.name],
  );

  const [search, setSearch] = useState('');
  const sidebarRef = useRef<HTMLElement>(null);
  const [workspaceReadOwner, setWorkspaceReadOwner] = useState<string>();
  useEffect(() => setSearch(''), [user?.id]);
  const searchText = search.trim().toLocaleLowerCase();
  const [secondary, setSecondary] = useState<{
    owner?: string;
    groups: { id: string; name: string }[];
    groupsLoaded: boolean;
    groupsError: boolean;
    attention: number | null;
  }>({ groups: [], groupsLoaded: false, groupsError: false, attention: null });
  useEffect(() => {
    let alive = true,
      generation = 0;
    const owner = user?.id;
    setSecondary({
      owner,
      groups: [],
      groupsLoaded: false,
      groupsError: false,
      attention: null,
    });
    const load = async () => {
      const ticket = ++generation;
      const results = await Promise.allSettled([
        api.get<{ groups: { id: string; name: string }[] }>('/api/bot-groups'),
        api.get<{ attention: unknown[] }>('/api/team-overview'),
        api.get<{ items: unknown[] }>('/api/tasks/attention'),
      ]);
      if (
        !alive ||
        generation !== ticket ||
        useAuthStore.getState().user?.id !== owner
      )
        return;
      setSecondary({
        owner,
        groups:
          results[0].status === 'fulfilled' ? results[0].value.groups : [],
        groupsLoaded: results[0].status === 'fulfilled',
        groupsError: results[0].status === 'rejected',
        attention: goalsEnabled
          ? results[1].status === 'fulfilled'
            ? results[1].value.attention.length
            : null
          : results[2].status === 'fulfilled'
            ? results[2].value.items.length
            : null,
      });
    };
    const stops = [
      'connected',
      'bot_group_update',
      'bot_group_access_revoked',
      'durable_session_update',
    ].map((event) => wsManager.on(event, () => void load()));
    const visible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(visible, 15000);
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);
    if (owner) void load();
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
      clearInterval(timer);
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [user?.id, goalsEnabled]);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameState, setRenameState] = useState({
    open: false,
    jid: '',
    name: '',
  });
  const {
    clearState,
    clearLoading,
    openClear,
    closeClear,
    handleClearConfirm,
  } = useClearWorkspace();

  // 窄 selector：整 store 订阅会让侧边栏跟着流式输出每帧重渲染。
  const groups = useChatStore((s) => s.groups);
  const currentGroup = useChatStore((s) => s.currentGroup);
  const selectGroup = useChatStore((s) => s.selectGroup);
  const loadGroups = useChatStore((s) => s.loadGroups);
  const loading = useChatStore((s) => s.loading);
  const workspaceReadError = useChatStore((s) => !!s.error);
  const togglePin = useChatStore((s) => s.togglePin);
  const {
    deleteState,
    deleteLoading,
    openDelete,
    closeDelete,
    handleDeleteConfirm,
  } = useDeleteWorkspace({
    onDeleted: () => {
      const nextJid = useChatStore.getState().currentGroup;
      const nextFolder = nextJid
        ? useChatStore.getState().groups[nextJid]?.folder
        : null;
      navigate(nextFolder ? `/chat/${nextFolder}` : '/chat');
    },
  });

  useEffect(() => {
    let alive = true;
    const owner = user?.id;
    setWorkspaceReadOwner(undefined);
    void loadGroups().then(() => {
      if (!alive || useAuthStore.getState().user?.id !== owner) return;
      setWorkspaceReadOwner(owner);
    });
    return () => {
      alive = false;
    };
  }, [user?.id, loadGroups]);

  const allGroups = useMemo(() => {
    const entries = Object.entries(groups).map(([jid, info]) => ({
      jid,
      ...info,
    }));
    return entries.sort(compareByLastActivity);
  }, [groups]);

  const visibleProfiles = profiles.filter(
    (profile) =>
      profile.owner_user_id === user?.id && profile.status === 'active',
  );
  const matchingProfiles = visibleProfiles.filter((profile) =>
    profile.name.toLocaleLowerCase().includes(searchText),
  );
  const matchingBotGroups =
    secondary.owner === user?.id
      ? secondary.groups.filter((group) =>
          group.name.toLocaleLowerCase().includes(searchText),
        )
      : [];
  const matchingRecentGroups = allGroups
    .filter(
      (group) =>
        (group.lastMessage || !!searchText) &&
        group.name.toLocaleLowerCase().includes(searchText),
    )
    .slice(0, 8);
  const queryProfile = new URLSearchParams(location.search);
  const activeProfileId =
    location.pathname === '/chat' || location.pathname.startsWith('/chat/')
      ? queryProfile.get('bot') ||
        (currentGroup ? groups[currentGroup]?.agent_profile_id : null)
      : location.pathname === '/bots'
        ? queryProfile.get('profile')
        : null;
  const searchHasMatches =
    matchingProfiles.length +
      matchingBotGroups.length +
      matchingRecentGroups.length >
    0;
  const searchCatalogReady =
    !!user?.id &&
    workspaceReadOwner === user.id &&
    !workspaceReadError &&
    !loading &&
    !profilesLoading &&
    !profilesError &&
    secondary.owner === user.id &&
    secondary.groupsLoaded;
  const searchCatalogError =
    workspaceReadError ||
    !!profilesError ||
    (secondary.owner === user?.id && secondary.groupsError);
  const searchState =
    conversationMode && !!searchText && !searchHasMatches
      ? searchCatalogReady
        ? 'empty'
        : searchCatalogError
          ? 'error'
          : 'loading'
      : null;
  const clearSearch = () => {
    setSearch('');
    requestAnimationFrame(() =>
      sidebarRef.current
        ?.querySelector<HTMLInputElement>('input[aria-label="搜索 Dot 和对话"]')
        ?.focus(),
    );
  };

  const handleGroupSelect = (jid: string, folder: string) => {
    selectGroup(jid);
    navigate(`/chat/${folder}`);
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="h-full flex flex-shrink-0">
        <nav
          ref={sidebarRef}
          data-primary-rail
          id={conversationMode ? 'desktop-conversation-list' : undefined}
          data-conversation-list={conversationMode || undefined}
          aria-label="桌面导航"
          className={cn(
            'product-sidebar-nav sidebar-polished h-full flex-shrink-0',
            conversationMode && 'feishu-conversation-list',
            collapsed && 'is-rail',
          )}
        >
          {conversationMode ? (
            <div className="feishu-list-heading">
              <h2>
                <MessagesSquare size={21} aria-hidden="true" />
                消息
              </h2>
            </div>
          ) : (
            <div className="product-brand">
              <img src={appIconUrl} alt="" />
              <span>{productAppName(appearance?.appName)}</span>
            </div>
          )}
          {!collapsed && (
            <div className="conversation-search">
              {conversationMode || SHELL_VARIANT === 'rakazo' ? (
                <SidebarSearch value={search} onChange={setSearch} />
              ) : (
                <button
                  type="button"
                  aria-label="Dot 和对话"
                  onClick={quickBot?.browse}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm text-muted-foreground"
                >
                  <Search size={16} />
                  <span className="truncate">搜索</span>
                </button>
              )}
              {!conversationMode && (
                <button
                  aria-label="新建 Dot"
                  onClick={quickBot?.show}
                  className="product-icon-action"
                >
                  <Plus size={18} />
                </button>
              )}
            </div>
          )}
          {conversationMode && (
            <div className="feishu-dot-shortcuts" aria-label="Dot 快捷入口">
              {visibleProfiles
                .flatMap((profile) => {
                  const workspace = allGroups.find(
                    (group) => group.agent_profile_id === profile.id,
                  );
                  return workspace ? [{ profile, workspace }] : [];
                })
                .slice(0, 4)
                .map(({ profile, workspace }) => (
                  <button
                    key={profile.id}
                    type="button"
                    title={profile.name}
                    aria-label={'打开 ' + profile.name + ' 的现有会话'}
                    aria-pressed={activeProfileId === profile.id}
                    onClick={() =>
                      handleGroupSelect(workspace.jid, workspace.folder)
                    }
                  >
                    <BotIdentityAvatar
                      bot={profileIdentity(profile)}
                      size="lg"
                    />
                    <span>{profile.name}</span>
                  </button>
                ))}
            </div>
          )}
          {collapsed && (
            <>
              <button
                type="button"
                className="product-nav-link"
                aria-label="Dot 和对话"
                title="Dot 和对话"
                onClick={quickBot?.browse}
              >
                <Search aria-hidden="true" />
              </button>
              <button
                type="button"
                className="product-nav-link"
                aria-label="新建 Dot"
                title="新建 Dot"
                onClick={quickBot?.show}
              >
                <Plus aria-hidden="true" />
              </button>
            </>
          )}
          {navItems
            .filter((item) =>
              conversationMode
                ? false
                : collapsed
                  ? item.section !== 'WORK' && item.path !== '/chat'
                  : !BOT_FIRST_HOME_ENABLED && item.path === '/chat',
            )
            .map(({ path, icon: Icon, label, section }) => {
              const active =
                productNavActive(path, location.pathname, location.search) ||
                (path === '/bots' &&
                  !!chief &&
                  new URLSearchParams(location.search).get('bot') === chief.id);
              return (
                <div key={path} className="w-full">
                  {section && <p className="product-nav-section">{section}</p>}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <SidebarNavigationLink
                        to={path}
                        active={active}
                        aria-label={label}
                        className="product-nav-link"
                      >
                        {path === '/bots' && chief ? (
                          <BotIdentityAvatar
                            bot={profileIdentity(chief)}
                            size="sm"
                          />
                        ) : (
                          <Icon />
                        )}
                        <span className="nav-label">{label}</span>
                      </SidebarNavigationLink>
                    </TooltipTrigger>
                    <TooltipContent side="right">{label}</TooltipContent>
                  </Tooltip>
                </div>
              );
            })}
          {!collapsed && (
            <div className="conversation-rail-list">
              <SidebarSection
                key={user?.id + ':dots'}
                title="Dot 助手"
                defaultExpanded
                expandForSearch={!!searchText}
                action={
                  <button
                    type="button"
                    aria-label="新建 Dot"
                    title="新建 Dot"
                    className="product-icon-action"
                    onClick={quickBot?.show}
                  >
                    <Plus size={18} />
                  </button>
                }
              >
                {matchingProfiles.map((profile) => {
                  const recent = allGroups.find(
                    (group) =>
                      group.agent_profile_id === profile.id &&
                      group.lastMessage,
                  );
                  return (
                    <Link
                      key={profile.id}
                      className={cn(
                        'product-nav-link sidebar-polish-dot-row',
                        conversationMode && 'feishu-conversation-row',
                      )}
                      to={'/bots?profile=' + encodeURIComponent(profile.id)}
                      aria-current={
                        queryProfile.get('bot') === profile.id ||
                        (location.pathname.startsWith('/chat/') &&
                          currentGroup &&
                          groups[currentGroup]?.agent_profile_id ===
                            profile.id &&
                          !groups[currentGroup]?.lastMessage)
                          ? 'page'
                          : undefined
                      }
                    >
                      <BotIdentityAvatar
                        bot={profileIdentity(profile)}
                        size={conversationMode ? 'lg' : 'sm'}
                      />
                      <span className="sidebar-polish-dot-name min-w-0 flex-1 truncate">
                        <span className="feishu-conversation-headline">
                          <span className="feishu-conversation-title">
                            <span className="feishu-conversation-name">
                              {profile.name}
                            </span>
                            {conversationMode && (
                              <span className="feishu-row-kind">Dot</span>
                            )}
                          </span>
                          {conversationMode && (
                            <ConversationTime
                              timestamp={recent?.lastMessageTime}
                            />
                          )}
                        </span>
                        {(recent?.lastMessage || conversationMode) && (
                          <span className="conversation-rail-preview">
                            {recent?.lastMessage || '与 Dot 对话'}
                          </span>
                        )}
                      </span>
                    </Link>
                  );
                })}
              </SidebarSection>
              <SidebarSection
                key={user?.id + ':groups'}
                title="群聊"
                defaultExpanded
                expandForSearch={!!searchText}
                action={
                  <button
                    type="button"
                    aria-label="新建群聊"
                    title="新建群聊"
                    onClick={() => quickBot?.createGroup()}
                    className="product-icon-action"
                  >
                    <Plus size={18} />
                  </button>
                }
              >
                {matchingBotGroups.map((group) => (
                  <NavLink
                    key={group.id}
                    className={cn(
                      'product-nav-link',
                      conversationMode && 'feishu-conversation-row',
                    )}
                    to={'/bot-groups/' + group.id}
                  >
                    {conversationMode ? (
                      <span className="feishu-group-avatar">
                        <Users size={22} />
                      </span>
                    ) : (
                      <MessageCircle />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      <span className="feishu-conversation-title">
                        <span className="feishu-conversation-name">
                          {group.name}
                        </span>
                      </span>
                      {conversationMode && (
                        <span className="conversation-rail-preview">
                          Dot 协作群聊
                        </span>
                      )}
                    </span>
                  </NavLink>
                ))}
              </SidebarSection>
              {searchState && (
                <div
                  className="feishu-search-state"
                  data-sidebar-search-state={searchState}
                  role="status"
                >
                  <Search size={26} aria-hidden="true" />
                  <p>
                    {searchState === 'empty'
                      ? '没有找到匹配的会话'
                      : searchState === 'error'
                        ? '暂时无法核对全部会话'
                        : '正在核对会话列表…'}
                  </p>
                  <span>
                    {searchState === 'empty'
                      ? '试试 Dot、群聊或工作区的名称。'
                      : searchState === 'error'
                        ? '稍后再试，或清除关键词查看现有列表。'
                        : '列表加载完成后再确认搜索结果。'}
                  </span>
                  <button type="button" onClick={clearSearch}>
                    清除关键词
                  </button>
                </div>
              )}
              {SHELL_VARIANT === 'rakazo' && (
                <button
                  type="button"
                  className="product-nav-link"
                  onClick={quickBot?.browse}
                >
                  <Search size={16} /> 浏览全部 Dot 和对话
                </button>
              )}
              <SidebarSection
                key={user?.id + ':workspaces'}
                title="工作区与会话管理"
                expandForSearch={!!searchText}
              >
                <SidebarSection
                  title="工作区"
                  expandForSearch={!!searchText}
                  action={
                    <button
                      type="button"
                      aria-label="新建工作区"
                      title="新建工作区"
                      onClick={() => setCreateOpen(true)}
                      className="product-icon-action"
                    >
                      <Plus size={18} />
                    </button>
                  }
                >
                  {loading && !allGroups.length ? (
                    <SkeletonCardList count={2} compact />
                  ) : (
                    allGroups
                      .filter(
                        (group) =>
                          !searchText ||
                          group.name.toLocaleLowerCase().includes(searchText) ||
                          group.agent_profile_name
                            ?.toLocaleLowerCase()
                            .includes(searchText),
                      )
                      .map((group) => (
                        <WorkspaceNavigationItem
                          key={group.jid}
                          workspace={group}
                          active={currentGroup === group.jid}
                          expandForSearch={!!searchText}
                          onSelect={handleGroupSelect}
                          onRename={(jid, name) =>
                            setRenameState({ open: true, jid, name })
                          }
                          onClear={openClear}
                          onDelete={openDelete}
                          onTogglePin={togglePin}
                        />
                      ))
                  )}
                </SidebarSection>
                <SidebarSection title="最近会话" expandForSearch={!!searchText}>
                  {matchingRecentGroups.map((group) => (
                    <button
                      key={group.jid}
                      className={cn(
                        'product-nav-link',
                        conversationMode && 'feishu-conversation-row',
                      )}
                      aria-current={
                        location.pathname.startsWith('/chat/') &&
                        currentGroup === group.jid &&
                        !queryProfile.get('bot')
                          ? 'page'
                          : undefined
                      }
                      onClick={() => handleGroupSelect(group.jid, group.folder)}
                    >
                      {conversationMode ? (
                        <span className="feishu-session-avatar">
                          <MessageCircle size={21} />
                        </span>
                      ) : (
                        <MessageCircle />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        <span className="feishu-conversation-headline">
                          <span className="feishu-conversation-title">
                            <span className="feishu-conversation-name">
                              {group.name}
                            </span>
                          </span>
                          {conversationMode && (
                            <ConversationTime
                              timestamp={group.lastMessageTime}
                            />
                          )}
                        </span>
                        {conversationMode && (
                          <span className="conversation-rail-preview">
                            {group.lastMessage}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </SidebarSection>
              </SidebarSection>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="product-nav-link"
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            aria-expanded={!collapsed}
          >
            <PanelLeftClose />
            <span className="nav-label">
              {conversationMode ? '收起消息列表' : '收起侧栏'}
            </span>
          </button>

          {/* Expanded rail already gives the remaining height to its list. */}
          {collapsed && <div className="flex-1" aria-hidden="true" />}

          {!conversationMode && (
            <>
              <SidebarNavigationLink
                to={workRailPath(goalsEnabled, 'work')}
                className="product-nav-link"
                aria-label="我的工作"
                active={productNavActive(
                  workRailPath(goalsEnabled, 'work'),
                  location.pathname,
                  location.search,
                )}
              >
                <Target />
                <span className="nav-label">我的工作</span>
              </SidebarNavigationLink>
              <SidebarNavigationLink
                to={workRailPath(goalsEnabled, 'attention')}
                className="product-nav-link"
                aria-label="需要你处理"
                active={productNavActive(
                  workRailPath(goalsEnabled, 'attention'),
                  location.pathname,
                  location.search,
                )}
              >
                <Bell />
                <span className="nav-label">需要你处理</span>
                {secondary.owner === user?.id &&
                  secondary.attention !== null &&
                  secondary.attention > 0 && (
                    <span className="attention-count">
                      {secondary.attention}
                    </span>
                  )}
              </SidebarNavigationLink>
              <AdvancedNavigation
                active={[
                  '/capabilities',
                  '/agent-profiles',
                  '/usage',
                  '/billing',
                  '/memory',
                ].some(
                  (path) =>
                    location.pathname === path ||
                    location.pathname.startsWith(path + '/'),
                )}
              />
              <SidebarNavigationLink
                to="/settings"
                className="product-nav-link"
                aria-label="设置"
                active={productNavActive(
                  '/settings',
                  location.pathname,
                  location.search,
                )}
              >
                <Settings />
                <span className="nav-label">设置</span>
              </SidebarNavigationLink>

              {/* User avatar popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <button aria-label="账号菜单" className="product-nav-link">
                    <EmojiAvatar
                      imageUrl={user?.avatar_url}
                      emoji={user?.avatar_emoji}
                      color={user?.avatar_color}
                      fallbackChar={userInitial}
                      size="md"
                      className="w-8 h-8"
                    />
                    <span className="nav-label truncate">
                      {user?.display_name || user?.username}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="right" align="end" className="w-44 p-1">
                  <div className="px-3 py-2 text-xs font-medium text-muted-foreground truncate border-b border-border mb-1">
                    {user?.display_name || user?.username}
                  </div>
                  <button
                    onClick={() => navigate('/settings?tab=profile')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-md hover:bg-accent text-foreground cursor-pointer"
                  >
                    <UserCog className="w-4 h-4" /> 个人设置
                  </button>
                  <button
                    onClick={async () => {
                      await useAuthStore.getState().logout();
                      navigate('/login');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-md hover:bg-destructive/10 text-destructive cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" /> 退出登录
                  </button>
                </PopoverContent>
              </Popover>
            </>
          )}
        </nav>
      </div>

      <CreateContainerDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleGroupSelect}
      />
      <RenameDialog
        open={renameState.open}
        jid={renameState.jid}
        currentName={renameState.name}
        onClose={() => setRenameState({ open: false, jid: '', name: '' })}
      />
      <ConfirmDialog
        open={clearState.open}
        onClose={closeClear}
        onConfirm={handleClearConfirm}
        title="重建工作区"
        message={`确认重建「${clearState.name}」？会永久删除全部聊天记录、上下文、所有子对话及其消息、工作目录文件，以及该工作区的全部 Memory（含版本历史、遗忘记录和 OpenDot 称呼偏好）；Home 还会重置首次唤醒状态。关联定时任务会停止并移入回收站，运行历史与持久化目录 (data/extra/) 保留。不可撤销。`}
        confirmText="确认重建"
        confirmVariant="danger"
        loading={clearLoading}
      />
      <DeleteWorkspaceDialog
        state={deleteState}
        onClose={closeDelete}
        onConfirm={handleDeleteConfirm}
        loading={deleteLoading}
      />
    </TooltipProvider>
  );
}
