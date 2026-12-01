// 极简 hash 路由
export type RouteId = 'venue' | 'library' | 'placement' | 'preview' | 'coverage' | 'switcher' | 'plans';

export const ROUTES: Array<{ id: RouteId; label: string; icon: string }> = [
  { id: 'venue', label: '场馆', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 21V9l9-5 9 5v12"/><path d="M3 21h18M9 21v-6h6v6"/></svg>' },
  { id: 'library', label: '机位库', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10h4l2 3v5h-6"/><circle cx="7" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/></svg>' },
  { id: 'placement', label: '机位布置', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="9"/></svg>' },
  { id: 'preview', label: '画面预览', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none"/></svg>' },
  { id: 'coverage', label: '覆盖分析', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/></svg>' },
  { id: 'switcher', label: '切换台', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="4" width="9" height="7" rx="1"/><rect x="13" y="4" width="9" height="7" rx="1"/><rect x="2" y="14" width="9" height="7" rx="1"/><rect x="13" y="14" width="9" height="7" rx="1"/></svg>' },
  { id: 'plans', label: '方案', icon: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h6"/></svg>' },
];

export function parseHash(): RouteId {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return (ROUTES.some((r) => r.id === h) ? h : 'venue') as RouteId;
}

export function navigate(id: RouteId): void {
  if (parseHash() === id) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = `#/${id}`;
  }
}

export type PageCleanup = () => void;
export type PageMount = (root: HTMLElement) => PageCleanup | void;

let currentCleanup: PageCleanup | null = null;

export function startRouter(mounts: Record<RouteId, PageMount>, root: HTMLElement, onRoute?: (r: RouteId) => void): () => void {
  const render = () => {
    const route = parseHash();
    if (currentCleanup) {
      try {
        currentCleanup();
      } catch (e) {
        console.error('[router] cleanup error', e);
      }
      currentCleanup = null;
    }
    root.innerHTML = '';
    const mount = mounts[route];
    if (mount) {
      const cleanup = mount(root);
      currentCleanup = cleanup ?? null;
    }
    onRoute?.(route);
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', render);
  render();
  return () => window.removeEventListener('hashchange', render);
}
