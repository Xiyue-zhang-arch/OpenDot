import {
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Pin,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { BotIdentityAvatar } from '../common/BotIdentityAvatar';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../ui/dropdown-menu';
import type { GroupInfo } from '../../types';

export function WorkspaceNavigationItem({
  workspace,
  active,
  onSelect,
  onRename,
  onClear,
  onDelete,
  onTogglePin,
  expandForSearch = false,
}: {
  workspace: GroupInfo & { jid: string };
  active: boolean;
  onSelect: (jid: string, folder: string) => void;
  onRename: (jid: string, name: string) => void;
  onClear: (jid: string, name: string) => void;
  onDelete: (jid: string, name: string) => void;
  onTogglePin: (jid: string) => void;
  expandForSearch?: boolean;
}) {
  return (
    <div className="sidebar-workspace" data-workspace-jid={workspace.jid}>
      <details open={expandForSearch || undefined}>
        <summary>
          <ChevronRight size={14} aria-hidden="true" />
          <span>{workspace.name}</span>
        </summary>
        <button
          type="button"
          className="sidebar-workspace-dot"
          aria-current={active ? 'page' : undefined}
          onClick={() => onSelect(workspace.jid, workspace.folder)}
        >
          {workspace.agent_profile_id && (
            <BotIdentityAvatar
              size="sm"
              bot={{
                profile_id: workspace.agent_profile_id,
                name: workspace.agent_profile_name || 'Dot',
                avatar_url: workspace.agent_profile_avatar_url,
                avatar_emoji: workspace.agent_profile_avatar_emoji,
                avatar_shape: workspace.agent_profile_avatar_shape,
                avatar_color: workspace.agent_profile_avatar_color,
              }}
            />
          )}
          <span>{workspace.agent_profile_name || '打开工作区会话'}</span>
        </button>
      </details>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="sidebar-workspace-menu"
            aria-label={workspace.name + '的更多操作'}
          >
            <MoreHorizontal size={16} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!workspace.is_my_home && (
            <DropdownMenuItem onSelect={() => onTogglePin(workspace.jid)}>
              <Pin size={15} />
              {workspace.pinned_at ? '取消固定' : '固定'}
            </DropdownMenuItem>
          )}
          {workspace.can_modify && (
            <>
              <DropdownMenuItem
                onSelect={() => onRename(workspace.jid, workspace.name)}
              >
                <Pencil size={15} />
                重命名
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => onClear(workspace.jid, workspace.name)}
              >
                <RotateCcw size={15} />
                重建工作区
              </DropdownMenuItem>
              {!workspace.is_my_home && (
                <DropdownMenuItem
                  onSelect={() => onDelete(workspace.jid, workspace.name)}
                  className="text-destructive"
                >
                  <Trash2 size={15} />
                  删除工作区
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
