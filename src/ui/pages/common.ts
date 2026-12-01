// 页面共享 UI 片段
import { h } from '../dom';
import { store } from '../../state/store';
import { SUPPORT_LABEL, type CameraRig } from '../../core/types';

export function pageHeader(title: string, desc: string, actions: HTMLElement[] = []): HTMLElement {
  return h('div', { class: 'page-header' },
    h('div', { class: 'page-header-text' },
      h('h2', {}, title),
      h('p', {}, desc)),
    h('div', { class: 'page-header-actions' }, ...actions),
  );
}

export function panel(title: string | HTMLElement, body: HTMLElement | HTMLElement[], opts: { class?: string; actions?: HTMLElement[] } = {}): HTMLElement {
  const head = h('div', { class: 'panel-head' },
    typeof title === 'string' ? h('h3', {}, title) : title,
    h('div', { class: 'panel-actions' }, ...(opts.actions ?? [])),
  );
  const b = h('div', { class: 'panel-body' }, ...(Array.isArray(body) ? body : [body]));
  return h('section', { class: `panel ${opts.class ?? ''}` }, head, b);
}

/** 机位选择下拉（带色点） */
export function cameraSelect(value: string, onChange: (id: string) => void, opts: { all?: boolean; includeDisabled?: boolean } = {}): HTMLElement {
  const sel = h('select', {
    class: 'select camera-select',
    onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value),
  }, ...store.rigs.filter((r) => opts.includeDisabled || r.enabled).map((r) =>
    h('option', { value: r.id, selected: r.id === value ? true : undefined }, `${r.code} · ${r.name}${r.enabled ? '' : '（停用）'}`),
  )) as HTMLSelectElement;
  sel.value = value;
  return h('div', { class: 'camera-select-wrap' },
    h('span', { class: 'camera-dot', style: { background: store.getRig(value)?.color ?? '#888' } }),
    sel,
  );
}

export function supportBadge(support: CameraRig['support']): HTMLElement {
  return h('span', { class: `support-badge support-${support}` }, SUPPORT_LABEL[support]);
}

/** 订阅 store，清理函数由页面 mount 返回 */
export function bindStore(fn: () => void): () => void {
  const unsub = store.subscribe(fn);
  fn();
  return unsub;
}

export function fmtCoord(v: number): string {
  return v.toFixed(1);
}

export function emptyHint(text: string): HTMLElement {
  return h('div', { class: 'empty-hint' }, text);
}
