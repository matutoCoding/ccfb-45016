// 应用外壳：顶部品牌 + 导航 + 状态芯片，主内容区，底部传输条
import { h } from './dom';
import { ROUTES, navigate, type RouteId } from './router';
import { buildTransportBar } from './TransportBar';
import { store } from '../state/store';

export interface ShellHandles {
  root: HTMLElement;
  pageRoot: HTMLElement;
  setActive: (r: RouteId) => void;
}

export function buildShell(): ShellHandles {
  const nav = h('nav', { class: 'top-nav' });
  const navButtons = new Map<RouteId, HTMLButtonElement>();
  for (const r of ROUTES) {
    const btn = h('button', {
      class: 'nav-btn',
      dataset: { route: r.id },
      onClick: () => navigate(r.id),
    }, h('span', { class: 'nav-icon', html: r.icon }), h('span', { class: 'nav-label' }, r.label)) as HTMLButtonElement;
    navButtons.set(r.id, btn);
    nav.appendChild(btn);
  }

  // 状态芯片（分析进度 / 事件数 / FPS），自行低频刷新
  const analysisChip = h('button', { class: 'status-chip status-analysis', title: '打开覆盖分析', onClick: () => navigate('coverage') },
    h('span', { class: 'chip-dot' }), h('span', { class: 'chip-text' }, '分析未运行'));
  const fpsChip = h('div', { class: 'status-chip status-fps', title: '渲染帧率 / 帧耗时 / 分辨率缩放' },
    h('span', { class: 'chip-text mono' }, 'FPS --'));
  const eventChip = h('button', { class: 'status-chip status-events', title: '打开覆盖分析 · 遮挡事件', onClick: () => navigate('coverage') },
    h('span', { class: 'chip-text' }, '遮挡事件 0'));

  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'brand' },
      h('span', { class: 'brand-mark', html: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/><path d="M12 7a5 5 0 010 10"/></svg>' }),
      h('div', { class: 'brand-text' },
        h('strong', {}, '转播机位规划系统'),
        h('span', { class: 'brand-sub' }, '篮球联赛 · 视锥覆盖 / 遮挡分析 / 切换台'))),
    nav,
    h('div', { class: 'top-status' }, analysisChip, eventChip, fpsChip),
  );

  const pageRoot = h('main', { id: 'page-root', class: 'page-root' });
  const transport = buildTransportBar();

  const shell = h('div', { id: 'app-shell', class: 'app-shell' }, topbar, pageRoot, transport);
  document.getElementById('app')!.appendChild(shell);

  // 状态芯片刷新
  const refreshChips = () => {
    const s = store.analysisStatus;
    const dirty = store.analysisDirty;
    const dot = analysisChip.querySelector('.chip-dot') as HTMLElement;
    const txt = analysisChip.querySelector('.chip-text') as HTMLElement;
    dot.className = 'chip-dot';
    if (s === 'running') {
      dot.classList.add('dot-running');
      txt.textContent = `分析 ${store.analysisProgress.pct}% · ${store.analysisProgress.stage.slice(0, 14)}`;
    } else if (s === 'error') {
      dot.classList.add('dot-error');
      txt.textContent = '分析失败';
    } else if (s === 'done' && store.analysis) {
      dot.classList.add(dirty ? 'dot-warn' : 'dot-ok');
      txt.textContent = dirty ? '机位已改 · 结果过期' : `分析完成 ${store.analysis.durationMs / 1000}s`;
    } else {
      txt.textContent = '分析未运行';
    }
    const evTxt = eventChip.querySelector('.chip-text') as HTMLElement;
    const basket = store.analysis?.totalBasketEvents ?? 0;
    const total = store.analysis?.totalEvents ?? 0;
    evTxt.textContent = store.analysis ? `篮架遮挡事件 ${basket} · 全部 ${total}` : '遮挡事件 –';
    eventChip.classList.toggle('chip-alert', basket > 0);

    const fpsTxt = fpsChip.querySelector('.chip-text') as HTMLElement;
    const p = store.perf;
    fpsTxt.textContent = `FPS ${p.fps || '--'} · ${p.renderMs ? p.renderMs.toFixed(1) : '--'}ms · ×${p.scale.toFixed(2)}`;
    fpsChip.classList.toggle('fps-good', p.fps >= 50);
    fpsChip.classList.toggle('fps-mid', p.fps >= 30 && p.fps < 50);
    fpsChip.classList.toggle('fps-bad', p.fps > 0 && p.fps < 30);
  };
  setInterval(refreshChips, 500);
  store.subscribe(refreshChips);
  refreshChips();

  return {
    root: shell,
    pageRoot,
    setActive: (r) => {
      navButtons.forEach((btn, id) => btn.classList.toggle('active', id === r));
    },
  };
}
