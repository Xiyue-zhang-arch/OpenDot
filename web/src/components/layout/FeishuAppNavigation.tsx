import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Target,
  UserCog,
} from 'lucide-react';
import { useQuickBot } from '../agents/QuickBotDialog';
import { EmojiAvatar } from '../common/EmojiAvatar';
import { useAuthStore } from '../../stores/auth';
import { useChatStore } from '../../stores/chat';
import { useGoalsAvailability } from '../../stores/goals';
import { productAppName } from '../../utils/brand';
import { productNavActive, workRailPath } from './nav-items';
import { SidebarNavigationLink } from './SidebarNavigationItem';
import { AdvancedNavigation } from './AdvancedNavigation';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import '../../styles/feishu-navigation.css';

/** Application destinations stay separate from the authorized conversation list. */
export function FeishuAppNavigation({
  conversationCollapsed,
  onToggleConversation,
}: {
  conversationCollapsed: boolean;
  onToggleConversation: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const quickBot = useQuickBot();
  const user = useAuthStore((state) => state.user);
  const appearance = useAuthStore((state) => state.appearance);
  const goals = useGoalsAvailability((state) => state.enabled);
  const unread = useChatStore((state) =>
    Object.values(state.unreadReplies).reduce((sum, count) => sum + count, 0),
  );
  const messageActive = ['/chat', '/bots', '/bot-groups', '/inbox'].some(
    (path) =>
      location.pathname === path || location.pathname.startsWith(path + '/'),
  );
  useEffect(() => {
    const search = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        quickBot?.browse();
      }
    };
    window.addEventListener('keydown', search);
    return () => window.removeEventListener('keydown', search);
  }, [quickBot?.browse]);

  return (
    <nav
      className="feishu-app-navigation"
      data-app-navigation
      aria-label="应用导航"
    >
      <div className="feishu-app-identity">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="账号菜单"
              className="feishu-account-trigger"
            >
              <EmojiAvatar
                imageUrl={user?.avatar_url}
                emoji={user?.avatar_emoji}
                color={user?.avatar_color}
                fallbackChar={(user?.display_name ||
                  user?.username ||
                  '?')[0].toUpperCase()}
                size="lg"
              />
            </button>
          </PopoverTrigger>
          <PopoverContent side="right" align="start" className="w-48 p-1">
            <p className="truncate border-b px-3 py-2 text-xs text-muted-foreground">
              {user?.display_name || user?.username}
            </p>
            <button
              type="button"
              className="product-nav-link"
              onClick={() => navigate('/settings?tab=profile')}
            >
              <UserCog size={16} />
              个人设置
            </button>
            <button
              type="button"
              className="product-nav-link text-destructive"
              onClick={async () => {
                await useAuthStore.getState().logout();
                navigate('/login');
              }}
            >
              <LogOut size={16} />
              退出登录
            </button>
          </PopoverContent>
        </Popover>
        <span className="feishu-app-name">
          {productAppName(appearance?.appName)}
        </span>
        <button
          type="button"
          className="feishu-app-create"
          aria-label="创建 Dot"
          title="创建 Dot"
          onClick={quickBot?.show}
        >
          <Plus size={17} />
        </button>
      </div>
      <button
        type="button"
        className="feishu-app-search"
        aria-label="打开搜索"
        title="搜索 (Ctrl+K)"
        onClick={quickBot?.browse}
      >
        <Search size={18} aria-hidden="true" />
        <span>
          搜索 <kbd>Ctrl+K</kbd>
        </span>
      </button>
      <div className="feishu-app-destinations">
        <SidebarNavigationLink
          to="/chat"
          active={messageActive}
          aria-label="消息"
          aria-expanded={messageActive ? !conversationCollapsed : undefined}
          aria-controls={
            messageActive ? 'desktop-conversation-list' : undefined
          }
          title={
            conversationCollapsed && messageActive ? '展开消息列表' : '消息'
          }
          onClick={(event) => {
            if (messageActive) {
              event.preventDefault();
              onToggleConversation();
            }
          }}
        >
          <MessageCircle />
          <span className="nav-label">消息</span>
          {unread > 0 && (
            <span className="feishu-unread-count">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </SidebarNavigationLink>
        <SidebarNavigationLink
          to={workRailPath(goals, 'work')}
          active={productNavActive(
            workRailPath(goals, 'work'),
            location.pathname,
            location.search,
          )}
          aria-label="我的工作"
          title="我的工作"
        >
          <Target />
          <span className="nav-label">我的工作</span>
        </SidebarNavigationLink>
        <SidebarNavigationLink
          to={workRailPath(goals, 'attention')}
          active={productNavActive(
            workRailPath(goals, 'attention'),
            location.pathname,
            location.search,
          )}
          aria-label="需要你处理"
          title="需要你处理"
        >
          <Bell />
          <span className="nav-label">需要你处理</span>
        </SidebarNavigationLink>
        <SidebarNavigationLink
          to="/memory"
          active={productNavActive(
            '/memory',
            location.pathname,
            location.search,
          )}
          aria-label="工作区记忆"
          title="工作区记忆"
        >
          <BookOpen />
          <span className="nav-label">工作区记忆</span>
        </SidebarNavigationLink>
        <AdvancedNavigation
          active={[
            '/capabilities',
            '/agent-profiles',
            '/usage',
            '/billing',
          ].some(
            (path) =>
              location.pathname === path ||
              location.pathname.startsWith(path + '/'),
          )}
        />
      </div>
      <div className="feishu-app-bottom">
        <SidebarNavigationLink
          to="/settings"
          active={productNavActive(
            '/settings',
            location.pathname,
            location.search,
          )}
          aria-label="设置"
          title="设置"
        >
          <Settings />
          <span className="nav-label">设置</span>
        </SidebarNavigationLink>
        <p className="feishu-app-user-name">
          {user?.display_name || user?.username}
        </p>
      </div>
    </nav>
  );
}
