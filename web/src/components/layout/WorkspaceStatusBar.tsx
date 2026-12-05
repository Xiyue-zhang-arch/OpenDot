import { Link } from 'react-router-dom';
import { BarChart3, Moon, Smartphone, Sun } from 'lucide-react';
import { useConnectionStatus } from '../../hooks/useConnectionStatus';
import { useTheme } from '../../hooks/useTheme';
import '../../styles/workspace-status-bar.css';

/** Desktop chrome only. Runtime and channel status remain owned by their stores. */
export function WorkspaceStatusBar() {
  const connection = useConnectionStatus();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const connectionLabel =
    connection === 'connected'
      ? '已连接服务端'
      : connection === 'offline'
        ? '网络已断开'
        : '正在连接服务端…';

  return (
    <div className="workspace-status-bar" data-workspace-status-bar>
      <div className="workspace-status-summary">
        <span
          className="workspace-connection-status"
          data-connection-state={connection}
          role="status"
          title={
            connection === 'connected'
              ? '已建立与服务端的实时连接'
              : '连接已断开，服务端任务不会因此停止'
          }
        >
          <span className="workspace-connection-dot" aria-hidden="true" />
          <span>{connectionLabel}</span>
        </span>
        <Link
          to="/usage"
          className="workspace-status-action workspace-usage-link"
          aria-label="查看用量"
        >
          <BarChart3 size={14} aria-hidden="true" />
          <span>用量</span>
        </Link>
      </div>

      <div className="workspace-status-tools">
        <button
          type="button"
          className="workspace-status-action"
          aria-label="跨设备接续"
          onClick={() => window.dispatchEvent(new Event('opendot:open-pocket'))}
        >
          <Smartphone size={15} aria-hidden="true" />
          <span>跨设备接续</span>
        </button>
        <button
          type="button"
          className="workspace-status-action"
          aria-label={dark ? '切换为浅色模式' : '切换为深色模式'}
          onClick={() => setTheme(dark ? 'light' : 'dark')}
        >
          {dark ? (
            <Sun size={15} aria-hidden="true" />
          ) : (
            <Moon size={15} aria-hidden="true" />
          )}
          <span>{dark ? '浅色' : '深色'}</span>
        </button>
      </div>
    </div>
  );
}
