import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { UnifiedSidebar } from '../../src/components/layout/UnifiedSidebar';

/** Mount the production rail beside the isolated ChatView visual fixture. */
export function mountDesignSidebar() {
  const aside = document.createElement('aside');
  Object.assign(aside.style, {
    position: 'fixed',
    inset: '0 auto 0 0',
    width: '260px',
  });
  document.body.appendChild(aside);
  const root = document.getElementById('root')!;
  root.style.marginLeft = '260px';
  root.style.width = 'calc(100% - 260px)';
  createRoot(aside).render(
    <MemoryRouter initialEntries={['/chat/e2e-mobile?bot=visual-preview-dot']}>
      <UnifiedSidebar collapsed={false} onToggleCollapse={() => {}} />
    </MemoryRouter>,
  );
}
