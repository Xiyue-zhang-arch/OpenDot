import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import '../../styles/page-header.css';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn('product-page-header', className)}>
      <div className="product-page-header__copy">
        <h1 className="product-page-title product-page-header__title">
          {title}
        </h1>
        {subtitle && (
          <p className="product-page-header__subtitle">{subtitle}</p>
        )}
      </div>
      {actions && <div className="product-page-header__actions">{actions}</div>}
    </div>
  );
}
