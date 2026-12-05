import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export function SidebarSection({
  title,
  defaultExpanded = false,
  expandForSearch = false,
  action,
  children,
}: {
  title: string;
  defaultExpanded?: boolean;
  expandForSearch?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const id = useId();
  const open = expanded || expandForSearch;
  return (
    <section className="sidebar-disclosure" data-sidebar-section={title}>
      <div className="sidebar-disclosure-heading">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronRight size={14} aria-hidden="true" />
          <span>{title}</span>
        </button>
        {action}
      </div>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
