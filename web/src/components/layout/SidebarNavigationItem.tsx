import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '../../lib/utils';

type ItemState = { active?: boolean };

/** Sidebar links and action triggers share one visual and current-page contract. */
export const SidebarNavigationLink = forwardRef<
  HTMLAnchorElement,
  LinkProps & ItemState
>(function SidebarNavigationLink({ active = false, className, ...props }, ref) {
  return (
    <Link
      {...props}
      ref={ref}
      className={cn('product-nav-link product-sidebar-item', className)}
      data-shell-nav-item="true"
      aria-current={active ? 'page' : undefined}
    />
  );
});

export const SidebarNavigationButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & ItemState & { compact?: boolean }
>(function SidebarNavigationButton(
  { active = false, compact = false, className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      className={cn(
        !compact && 'product-nav-link',
        'product-sidebar-item',
        className,
      )}
      data-shell-nav-item="true"
      aria-current={active ? 'page' : undefined}
    />
  );
});
