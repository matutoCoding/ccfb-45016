// 极简 DOM 构建工具与通用 UI 组件（无框架）
export type ElChild = Node | string | null | undefined | false;

/** 创建元素：h('div', {class:'x', onClick}, children) */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: ElChild[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val === null || val === undefined || val === false) continue;
    if (key === 'class' || key === 'className') {
      el.className = String(val);
    } else if (key === 'text') {
      el.textContent = String(val);
    } else if (key === 'html') {
      el.innerHTML = String(val);
    } else if (key === 'style' && typeof val === 'object') {
      Object.assign(el.style, val as Partial<CSSStyleDeclaration>);
    } else if (key === 'dataset' && typeof val === 'object') {
      Object.assign(el.dataset, val as Record<string, string>);
    } else if (key.startsWith('on') && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val as EventListener);
    } else if (key === 'value') {
      (el as HTMLInputElement).value = String(val);
    } else if (key === 'checked') {
      (el as HTMLInputElement).checked = Boolean(val);
    } else if (key === 'disabled') {
      (el as HTMLButtonElement).disabled = Boolean(val);
    } else if (key === 'for') {
      el.setAttribute('for', String(val));
    } else {
      el.setAttribute(key, String(val));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

export function clear(el: HTMLElement): void {
  el.innerHTML = '';
}

export function mountChildren(el: HTMLElement, children: ElChild[]): void {
  clear(el);
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

/** 数字滑块行（带数值显示与单位） */
export function sliderRow(opts: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  accent?: string;
}): HTMLElement {
  const valText = h('span', { class: 'slider-val' }, opts.format ? opts.format(opts.value) : `${opts.value}${opts.unit ?? ''}`);
  const input = h('input', {
    type: 'range',
    min: opts.min,
    max: opts.max,
    step: opts.step ?? 0.1,
    value: opts.value,
    class: 'slider',
    style: { accentColor: opts.accent ?? '#4f9dff' },
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      valText.textContent = opts.format ? opts.format(v) : `${v}${opts.unit ?? ''}`;
      opts.onChange(v);
    },
  }) as HTMLInputElement;
  return h('label', { class: 'slider-row' },
    h('span', { class: 'slider-label' }, opts.label),
    h('span', { class: 'slider-control' }, input, valText),
  );
}

export function selectRow<T extends string>(opts: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}): HTMLElement {
  const sel = h('select', {
    class: 'select',
    onChange: (e: Event) => opts.onChange((e.target as HTMLSelectElement).value as T),
  }, ...opts.options.map((o) => h('option', { value: o.value, selected: o.value === opts.value ? true : undefined }, o.label))) as HTMLSelectElement;
  sel.value = opts.value;
  return h('label', { class: 'select-row' }, h('span', { class: 'slider-label' }, opts.label), sel);
}

export function button(label: string, onClick: () => void, opts: { class?: string; title?: string; disabled?: boolean; icon?: string } = {}): HTMLButtonElement {
  return h('button', {
    class: `btn ${opts.class ?? ''}`,
    title: opts.title ?? '',
    disabled: opts.disabled ?? false,
    onClick,
  }, opts.icon ? h('span', { class: 'btn-icon' }, opts.icon) : null, label) as HTMLButtonElement;
}

export function badge(text: string, tone: 'info' | 'ok' | 'warn' | 'danger' | 'muted' = 'muted'): HTMLElement {
  return h('span', { class: `badge badge-${tone}` }, text);
}

/** 轻量 toast */
let toastHost: HTMLElement | null = null;
export function toast(message: string, tone: 'info' | 'ok' | 'warn' | 'error' = 'info'): void {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host' });
    document.body.appendChild(toastHost);
  }
  const t = h('div', { class: `toast toast-${tone}` }, message);
  toastHost.appendChild(t);
  setTimeout(() => {
    t.classList.add('toast-out');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}

/** 模态框（返回关闭函数） */
export function modal(title: string, content: HTMLElement | string, footer?: HTMLElement): () => void {
  const overlay = h('div', { class: 'modal-overlay' });
  const dialog = h('div', { class: 'modal-dialog', role: 'dialog' });
  const head = h('div', { class: 'modal-head' }, h('h3', {}, title), button('×', close, { class: 'btn-ghost btn-icon-close' }));
  const body = h('div', { class: 'modal-body' }, typeof content === 'string' ? h('div', { html: content }) : content);
  dialog.append(head, body);
  if (footer) dialog.appendChild(h('div', { class: 'modal-foot' }, footer));
  overlay.appendChild(dialog);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });
  document.body.appendChild(overlay);
  function close() {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  return close;
}

/** 下载文本文件 */
export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** CSV 转义 */
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
