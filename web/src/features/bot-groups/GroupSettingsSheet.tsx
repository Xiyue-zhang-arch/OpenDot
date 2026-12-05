import type { ReactNode, RefObject } from 'react';
import { Users, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';

/** Keep the exit reachable while a long member/settings form scrolls. */
export function GroupSettingsSheet({
  children,
  side,
  returnFocus,
}: {
  children: ReactNode;
  side: 'right' | 'bottom';
  returnFocus?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <SheetContent
      side={side}
      showCloseButton={false}
      className="group-settings-panel gap-0 overflow-hidden"
      onCloseAutoFocus={
        returnFocus
          ? (event) => {
              event.preventDefault();
              requestAnimationFrame(() => {
                if (returnFocus.current?.isConnected) {
                  returnFocus.current.focus({ preventScroll: true });
                }
              });
            }
          : undefined
      }
    >
      <SheetHeader className="group-settings-panel-header relative shrink-0 border-b pr-16">
        <span className="group-panel-eyebrow">
          <Users size={15} aria-hidden="true" />
          团队与授权
        </span>
        <SheetTitle>群聊设置</SheetTitle>
        <SheetDescription>
          邀请 Dot、调整回复方式，或管理文件与工具。
        </SheetDescription>
        <SheetClose asChild>
          <Button
            aria-label="关闭群聊设置"
            variant="ghost"
            size="icon"
            className="absolute right-3 top-3 size-11"
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </SheetClose>
      </SheetHeader>
      <div className="group-settings-scroll min-h-0 flex-1 space-y-4 overflow-y-auto pb-4">
        {children}
      </div>
    </SheetContent>
  );
}
