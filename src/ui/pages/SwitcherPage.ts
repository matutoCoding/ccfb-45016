// 页面 6：切换台 —— 六机位 16:9 同屏（单 Canvas 多视口），模拟导播预览/节目切换，
// 支持点击选预览、双击/C 键切出、自动导播（按球位与遮挡打分）、切换记录与帧率监控。
import { h, button, toast } from '../dom';
import { pageHeader, panel } from './common';
import { getStage } from '../../babylon/Stage';
import { store } from '../../state/store';
import { formatTime } from '../../core/vec';
import type { RoutePageMount } from './types';

interface CellOverlay {
  cellBtn: HTMLButtonElement;
  frame: HTMLDivElement;
  label: HTMLDivElement;
  warn: HTMLSpanElement;
}

export const mountSwitcherPage: RoutePageMount = (root) => {
  const stageSlot = h('div', { class: 'stage-slot' });
  const overlay = h('div', { class: 'switcher-overlay' });
  const stageWrap = h('div', { class: 'stage-wrap switcher-stage-wrap' }, stageSlot, overlay);

  // 每个启用机位一个覆盖层（位置由 rAF 按 Stage 视口布局对齐）
  const overlays = new Map<string, CellOverlay>();
  const buildOverlays = () => {
    overlay.innerHTML = '';
    overlays.clear();
    for (const rig of store.rigs.filter((r) => r.enabled)) {
      const warn = h('span', { class: 'sw-warn' }) as HTMLSpanElement;
      const label = h('div', { class: 'sw-label' },
        h('span', { class: 'sw-label-code', style: { background: rig.color } }, rig.code),
        h('span', { class: 'sw-label-name' }, rig.name),
        warn);
      const frame = h('div', { class: 'sw-frame' }, label,
        h('span', { class: 'sw-tally sw-pgm' }, 'PGM'),
        h('span', { class: 'sw-tally sw-pvw' }, 'PVW'));
      const cellBtn = h('button', {
        class: 'sw-cell',
        title: `选择 ${rig.code} 为预览；双击直接切出`,
        onClick: () => store.setPreview(rig.id),
        onDblClick: () => { store.setPreview(rig.id); store.cut(); },
      }) as HTMLButtonElement;
      overlay.append(cellBtn, frame);
      overlays.set(rig.id, { cellBtn, frame, label, warn });
    }
  };
  buildOverlays();

  // ---------- 右侧控制台 ----------
  const sourceGrid = h('div', { class: 'source-grid' });
  const renderSources = () => {
    sourceGrid.innerHTML = '';
    for (const rig of store.rigs) {
      const isPgm = rig.id === store.programId;
      const isPvw = rig.id === store.previewId;
      const b = h('button', {
        class: `source-btn ${isPgm ? 'pgm' : ''} ${isPvw ? 'pvw' : ''} ${rig.enabled ? '' : 'off'}`,
        onClick: () => { if (rig.enabled) store.setPreview(rig.id); else toast('该机位已停用，请先在布置页启用', 'warn'); },
      },
        h('span', { class: 'source-dot', style: { background: rig.color } }),
        h('span', { class: 'source-text' }, h('strong', {}, rig.code), h('small', {}, rig.name)),
        h('span', { class: 'source-tally' }, isPgm ? 'PGM' : isPvw ? 'PVW' : ''),
      );
      sourceGrid.appendChild(b);
    }
  };
  renderSources();

  const cutBtn = h('button', { class: 'cut-btn', onClick: () => store.cut() }, h('span', { class: 'cut-btn-label' }, 'CUT 切出'), h('span', { class: 'cut-btn-sub' }, `预览 ${store.getRig(store.previewId)?.code ?? '–'} → 节目`)) as HTMLButtonElement;

  const autoBtn = button('🤖 自动导播：关', () => {
    store.setAutoDirector(!store.autoDirector);
  }, { class: 'btn-ghost btn-block' });

  const logHost = h('div', { class: 'switch-log' });
  const renderLog = () => {
    logHost.innerHTML = '';
    if (store.switchLog.length === 0) {
      logHost.appendChild(h('div', { class: 'empty-hint' }, '还没有切换记录。选择预览机位后按 CUT。'));
      return;
    }
    for (const item of store.switchLog.slice(0, 20)) {
      const fromCode = store.getRig(item.from)?.code ?? item.from;
      const toCode = store.getRig(item.to)?.code ?? item.to;
      logHost.appendChild(h('div', { class: 'log-row' },
        h('span', { class: 'mono log-time' }, formatTime(item.t)),
        h('span', { class: 'log-switch' }, `${fromCode} → ${toCode}`)));
    }
  };
  renderLog();

  const fpsBig = h('div', { class: 'fps-big mono' }, 'FPS –');
  const fpsDetail = h('div', { class: 'fps-detail mono' }, '');
  const shadowCb = h('input', { type: 'checkbox', checked: store.shadowsEnabled ? true : undefined,
    onChange: (e: Event) => store.setShadows((e.target as HTMLInputElement).checked) }) as HTMLInputElement;

  const consolePanel = panel('切换台控制台', h('div', { class: 'switch-console' },
    h('div', { class: 'switch-status-row' },
      h('div', { class: 'tally-box tally-pgm-box' }, h('span', {}, '节目 PGM'), h('strong', { class: 'mono' }, store.getRig(store.programId)?.code ?? '–')),
      h('div', { class: 'tally-box tally-pvw-box' }, h('span', {}, '预览 PVW'), h('strong', { class: 'mono' }, store.getRig(store.previewId)?.code ?? '–'))),
    sourceGrid,
    cutBtn,
    autoBtn,
    h('label', { class: 'check-row check-row-lg' }, shadowCb, '实时阴影（关闭可提升帧率）'),
    h('div', { class: 'perf-box' }, fpsBig, fpsDetail),
    h('div', { class: 'switch-log-head' }, '切换记录'),
    logHost,
  ), { class: 'switch-console-panel' });

  const page = h('div', { class: 'page page-switcher' },
    pageHeader('切换台模式', '六机位画面在同一个 Babylon 画布中以多视口同时渲染（每个视口严格 16:9，与 Worker 视锥一致）。点击画面格子或源按钮选择预览，CUT / 双击 / C 键切出；自动导播依据球位视锥与遮挡打分。目标：六机同屏 ≥ 30 FPS。'),
    h('div', { class: 'page-body switcher-layout' }, stageWrap, consolePanel),
  );
  root.appendChild(page);

  const stage = getStage();
  stage.setMode('switcher');
  stage.attach(stageSlot);

  // ---------- 覆盖层对齐 + HUD 数据 ----------
  let raf = 0;
  let warnTimer = 0;
  const align = (now: number) => {
    const snap = stage.getLayoutSnapshot();
    for (const [id, ov] of overlays) {
      const cell = snap.cells.get(id);
      const img = snap.css.get(id);
      if (cell) {
        ov.cellBtn.style.display = 'block';
        ov.cellBtn.style.left = `${cell.left}px`;
        ov.cellBtn.style.top = `${cell.top}px`;
        ov.cellBtn.style.width = `${cell.width}px`;
        ov.cellBtn.style.height = `${cell.height}px`;
      } else {
        ov.cellBtn.style.display = 'none';
      }
      if (img) {
        ov.frame.style.display = 'block';
        ov.frame.style.left = `${img.left}px`;
        ov.frame.style.top = `${img.top}px`;
        ov.frame.style.width = `${img.width}px`;
        ov.frame.style.height = `${img.height}px`;
      } else {
        ov.frame.style.display = 'none';
      }
      const rig = store.getRig(id);
      ov.frame.classList.toggle('is-pgm', id === store.programId);
      ov.frame.classList.toggle('is-pvw', id === store.previewId);
      ov.cellBtn.classList.toggle('selected-pvw', id === store.previewId);
      if (rig) ov.label.querySelector('.sw-label-name')!.textContent = rig.name;
    }
    fpsBig.textContent = `FPS ${store.perf.fps || '–'}`;
    fpsBig.className = `fps-big mono ${store.perf.fps >= 50 ? 'fps-good' : store.perf.fps >= 30 ? 'fps-mid' : 'fps-bad'}`;
    fpsDetail.textContent = `场景渲染 ${store.perf.renderMs?.toFixed(1) ?? '–'}ms/帧 · 分辨率缩放 ×${store.perf.scale.toFixed(2)} · ${store.rigs.filter((r) => r.enabled).length} 路视口`;
    autoBtn.textContent = store.autoDirector ? '🤖 自动导播：开（每 2.6s 按球位切机）' : '🤖 自动导播：关';
    autoBtn.classList.toggle('btn-active', store.autoDirector);
    cutBtn.querySelector('.cut-btn-sub')!.textContent = `预览 ${store.getRig(store.previewId)?.code ?? '–'} → 节目`;

    if (now - warnTimer > 600) {
      warnTimer = now;
      const f = Math.round(store.time * store.tracking.fps);
      const P = store.tracking.players.length;
      for (const [id, ov] of overlays) {
        const cam = store.analysis?.cameras.find((c) => c.cameraId === id);
        let basket = 0;
        let any = 0;
        if (cam) {
          for (let i = 0; i < P; i++) {
            const code = cam.timeline.vis[f * P + i];
            if (code === 2) basket++;
            if (code >= 2) any++;
          }
        }
        ov.warn.textContent = basket > 0 ? `⛔篮架挡 ${basket}` : any > 0 ? `遮挡 ${any}` : '';
        ov.warn.classList.toggle('show', any > 0);
      }
      renderLog();
    }
    raf = requestAnimationFrame(align);
  };
  raf = requestAnimationFrame(align);

  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'c' || e.key === 'C' || e.key === 'Enter') {
      e.preventDefault();
      store.cut();
    }
  };
  window.addEventListener('keydown', onKey);

  const unsub = store.subscribe(() => { renderSources(); renderLog(); });

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    unsub();
  };
};
