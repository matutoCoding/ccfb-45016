// 页面 5：覆盖分析 —— Worker 全量计算入口、覆盖地图、遮挡时间轴、遮挡事件清单与准确性自检
import { h, button, modal, toast } from '../dom';
import { pageHeader, panel, emptyHint } from './common';
import { CoverageMapView } from '../map2d';
import { TimelineStrip } from '../TimelineStrip';
import { store } from '../../state/store';
import { runAnalysis } from '../../state/analysisRunner';
import { runSelfCheck, type SelfCheckItem } from '../../core/selfcheck';
import { getStage } from '../../babylon/Stage';
import { formatTime } from '../../core/vec';
import { OCCLUDER_CATEGORY_LABEL, type OcclusionEvent, type OccluderCategory } from '../../core/types';
import type { RoutePageMount } from './types';

type CatFilter = 'all' | OccluderCategory;

const EPISODES = [
  { key: 'E1', title: 'E1 · 东端篮架立柱', cam: 'RIG-CAM03', player: 'A33', t: 124, desc: 'A33 韩擎在篮架前滞留 20.5s' },
  { key: 'E2', title: 'E2 · 西端篮架立柱', cam: 'RIG-CAM04', player: 'B55', t: 324, desc: 'B55 石岩对称场景 22.5s' },
  { key: 'E3', title: 'E3 · 东侧看台观众', cam: 'RIG-CAM06', player: 'B14', t: 448, desc: 'B14 吴峥底角被第 5 排观众挡 34.5s' },
];

export const mountCoveragePage: RoutePageMount = (root) => {
  let cameraId = store.selectedCameraId || 'RIG-CAM01';
  let catFilter: CatFilter = 'all';
  let selectedEventId: string | null = null;
  let mapView: CoverageMapView | null = null;
  let timeline: TimelineStrip | null = null;

  // ---------- 工具栏 ----------
  const stepSel = h('select', { class: 'select select-sm' },
    h('option', { value: '1' }, '网格 1.0m（快）'),
    h('option', { value: '0.5', selected: true }, '网格 0.5m（标准）'),
    h('option', { value: '0.25' }, '网格 0.25m（精细）'),
  ) as HTMLSelectElement;

  const progressBar = h('div', { class: 'progress-bar' }, h('div', { class: 'progress-fill', style: { width: '0%' } }));
  const progressText = h('span', { class: 'progress-text mono' }, '尚未运行分析');

  const runBtn = button('▶ 运行覆盖与遮挡分析（Web Worker）', async () => {
    runBtn.disabled = true;
    try {
      const step = Number(stepSel.value);
      const r = await runAnalysis(true, step);
      if (r) toast(`分析完成：${r.cameras.length} 机位 · ${r.totalBasketEvents} 起篮架遮挡事件 · 耗时 ${(r.durationMs / 1000).toFixed(1)}s`, 'ok');
    } finally {
      runBtn.disabled = false;
    }
  }, { class: 'btn-primary' });

  const selfCheckBtn = button('🧪 遮挡算法自检', () => openSelfCheck(), { class: 'btn-ghost' });

  const toolbar = h('div', { class: 'coverage-toolbar' }, runBtn, stepSel, selfCheckBtn,
    h('div', { class: 'progress-wrap' }, progressBar, progressText));

  // ---------- 验证回合横幅 ----------
  const episodeBanner = h('div', { class: 'episode-banner' },
    h('div', { class: 'episode-banner-title' }, '🎯 内置遮挡验证回合（点击跳转到时刻并定位事件）'),
    h('div', { class: 'episode-cards' }, ...EPISODES.map((ep) =>
      h('button', { class: 'episode-card', onClick: () => focusEpisode(ep.cam, ep.player, ep.t) },
        h('strong', {}, ep.title),
        h('span', {}, ep.desc),
        h('span', { class: 'episode-go' }, `跳转 ${formatTime(ep.t)} →`)))));

  // ---------- 机位标签页 ----------
  const camTabs = h('div', { class: 'cam-tabs' });
  const renderCamTabs = () => {
    camTabs.innerHTML = '';
    for (const rig of store.rigs) {
      const ca = store.analysis?.cameras.find((c) => c.cameraId === rig.id);
      const tab = h('button', {
        class: `cam-tab ${rig.id === cameraId ? 'active' : ''}`,
        style: { '--cam-color': rig.color } as Record<string, string>,
        onClick: () => {
          cameraId = rig.id;
          store.selectCamera(rig.id);
          mapView?.setCamera(cameraId);
          timeline?.setCamera(cameraId);
          selectedEventId = null;
          mapView?.setSelectedEvent(null);
          renderAll();
        },
      },
        h('span', { class: 'cam-tab-dot', style: { background: rig.color } }),
        h('span', { class: 'cam-tab-code' }, rig.code),
        h('span', { class: 'cam-tab-cov mono' }, ca ? `${(ca.stats.coveragePct * 100).toFixed(0)}%` : '–'),
        ca && ca.stats.basketBlockEvents > 0 ? h('span', { class: 'cam-tab-alert' }, String(ca.stats.basketBlockEvents)) : null,
      );
      camTabs.appendChild(tab);
    }
  };

  // ---------- 地图 + 时间轴 ----------
  const mapCanvas = h('canvas', { class: 'coverage-map-canvas' }) as HTMLCanvasElement;
  const mapCard = panel('覆盖图（俯视）· 绿=可见 / 红=遮挡 / 灰=视锥外', mapCanvas, { class: 'map-card' });
  const tlCanvas = h('canvas', { class: 'timeline-canvas' }) as HTMLCanvasElement;
  const timelineCard = panel('逐帧遮挡时间轴（10 名球员 × 10 分钟，点击/拖拽跳转）', tlCanvas, { class: 'timeline-card' });

  // ---------- 右侧统计 + 事件 ----------
  const statsHost = h('div', { class: 'stat-grid' });
  const filterRow = h('div', { class: 'filter-chips' },
    ...(['all', 'basket', 'stand', 'adboard', 'screen'] as CatFilter[]).map((f) =>
      h('button', {
        class: `filter-chip ${catFilter === f ? 'active' : ''}`,
        onClick: () => { catFilter = f; renderEvents(); renderFilterChips(); },
      }, f === 'all' ? '全部' : OCCLUDER_CATEGORY_LABEL[f])));
  const eventsHost = h('div', { class: 'event-list' });
  const eventsPanel = panel('遮挡事件清单（按开始时间）', h('div', { class: 'events-panel-body' }, filterRow, eventsHost), { class: 'events-panel' });

  const rightCol = h('div', { class: 'coverage-side' }, statsHost, eventsPanel);

  const mainCol = h('div', { class: 'coverage-main' }, camTabs, mapCard, timelineCard);

  const page = h('div', { class: 'page page-coverage' },
    pageHeader('覆盖分析', '在 Web Worker 中对每个机位计算球场覆盖网格与 6001 帧 × 10 名球员的射线遮挡；篮架/观众/广告板/大屏全部作为解析几何参与求交，事件可逐段定位到比赛时刻。'),
    toolbar,
    episodeBanner,
    h('div', { class: 'page-body coverage-layout' }, mainCol, rightCol),
  );
  root.appendChild(page);

  mapView = new CoverageMapView(mapCanvas, cameraId);
  timeline = new TimelineStrip(tlCanvas, cameraId);

  // ---------- 渲染 ----------
  function renderStats() {
    const ca = store.analysis?.cameras.find((c) => c.cameraId === cameraId);
    statsHost.innerHTML = '';
    const cards: Array<[string, string, string, string]> = ca
      ? [
          ['球场覆盖率', `${(ca.stats.coveragePct * 100).toFixed(1)}%`, ca.stats.coveragePct > 0.6 ? 'ok' : 'warn', '网格可见格子占比'],
          ['篮架遮挡事件', String(ca.stats.basketBlockEvents), ca.stats.basketBlockEvents > 0 ? 'danger' : 'ok', '球员上半身被篮架挡的连续段'],
          ['其他遮挡事件', String(ca.stats.otherBlockEvents), ca.stats.otherBlockEvents > 0 ? 'warn' : 'ok', '观众/广告板/大屏等'],
          ['球员可见帧占比', `${(ca.stats.playerVisiblePct * 100).toFixed(1)}%`, 'info', '全部帧×球员中完全可见比例'],
        ]
      : [
          ['球场覆盖率', '–', 'muted', '运行分析后显示'],
          ['篮架遮挡事件', '–', 'muted', ''],
          ['其他遮挡事件', '–', 'muted', ''],
          ['球员可见帧占比', '–', 'muted', ''],
        ];
    for (const [label, value, tone, hint] of cards) {
      statsHost.appendChild(h('div', { class: `stat-card stat-${tone}` },
        h('span', { class: 'stat-label' }, label),
        h('strong', { class: 'stat-value mono' }, value),
        h('span', { class: 'stat-hint' }, hint)));
    }
  }

  function renderFilterChips() {
    filterRow.querySelectorAll<HTMLButtonElement>('.filter-chip').forEach((b, i) => {
      const f = (['all', 'basket', 'stand', 'adboard', 'screen'] as CatFilter[])[i];
      b.classList.toggle('active', f === catFilter);
    });
  }

  function renderEvents() {
    eventsHost.innerHTML = '';
    const ca = store.analysis?.cameras.find((c) => c.cameraId === cameraId);
    if (!ca) {
      eventsHost.appendChild(emptyHint('分析结果将在这里列出每个机位的遮挡事件。点击上方“运行分析”开始（约 6 秒）。'));
      return;
    }
    let events: OcclusionEvent[] = ca.events;
    if (catFilter !== 'all') events = events.filter((e) => e.category === catFilter);
    if (events.length === 0) {
      eventsHost.appendChild(emptyHint('当前筛选下没有遮挡事件。'));
      return;
    }
    const shown = events.slice(0, 120);
    for (const ev of shown) {
      const row = h('div', {
        class: `event-row event-cat-${ev.category} ${selectedEventId === ev.id ? 'selected' : ''}`,
        onClick: () => selectEvent(ev),
      },
        h('div', { class: 'event-row-top' },
          h('span', { class: `event-cat-badge cat-${ev.category}` }, OCCLUDER_CATEGORY_LABEL[ev.category]),
          h('strong', { class: 'event-player' }, `#${ev.jersey} ${ev.playerName}`),
          h('span', { class: 'event-time mono' }, `${formatTime(ev.startT)}–${formatTime(ev.endT, false)}`),
        ),
        h('div', { class: 'event-row-bottom' },
          h('span', { class: 'event-blocker' }, `遮挡体：${ev.occluderLabel}`),
          h('span', { class: 'event-dur mono' }, `${ev.durationSec.toFixed(1)}s`),
          button('定位 ▸', (e?: Event) => { if (e) e.stopPropagation(); focusEvent(ev); }, { class: 'btn-ghost btn-sm' }),
        ),
      );
      // 让按钮点击不触发行选中的双重处理：按钮自身 stopPropagation 已在包装中
      eventsHost.appendChild(row);
    }
    if (events.length > shown.length) {
      eventsHost.appendChild(h('div', { class: 'event-more' }, `其余 ${events.length - shown.length} 起事件请用筛选/时间轴查看`));
    }
  }

  function selectEvent(ev: OcclusionEvent) {
    selectedEventId = ev.id;
    mapView?.setSelectedEvent(ev.id);
    getStage().setHighlight(ev.occluderId);
    renderEvents();
  }

  function focusEvent(ev: OcclusionEvent) {
    selectEvent(ev);
    store.seek(ev.startT + Math.min(1, ev.durationSec / 2));
    toast(`已定位到 ${ev.cameraCode} · ${ev.playerName} · ${formatTime(ev.startT)}`, 'info');
  }

  function focusEpisode(camId: string, playerId: string, t: number) {
    cameraId = camId;
    store.selectCamera(camId);
    mapView?.setCamera(camId);
    timeline?.setCamera(camId);
    store.seek(t);
    const ev = store.analysis?.cameras.find((c) => c.cameraId === camId)?.events
      .find((e) => e.playerId === playerId && t >= e.startT - 2 && t <= e.endT + 2);
    if (ev) {
      selectedEventId = ev.id;
      mapView?.setSelectedEvent(ev.id);
      getStage().setHighlight(ev.occluderId);
    }
    renderAll();
    toast(`已跳转到验证回合时刻 ${formatTime(t)}`, 'ok');
  }

  function renderProgress() {
    const st = store.analysisStatus;
    const pct = st === 'done' ? 100 : st === 'running' ? store.analysisProgress.pct : st === 'error' ? 0 : 0;
    (progressBar.firstElementChild as HTMLElement).style.width = `${pct}%`;
    progressBar.classList.toggle('running', st === 'running');
    progressText.textContent = st === 'running'
      ? `${store.analysisProgress.stage}（${pct}%）`
      : st === 'done' && store.analysis
        ? `完成于 ${(store.analysis.durationMs / 1000).toFixed(1)}s · 网格 ${store.analysis.gridStep}m · ${store.analysis.cameras.length} 机位`
        : st === 'error' ? `分析失败：${store.analysisError.slice(0, 80)}` : '尚未运行分析';
  }

  function renderAll() {
    renderCamTabs();
    renderStats();
    renderEvents();
    renderProgress();
  }

  const unsub = store.subscribe(() => renderAll());
  renderAll();

  // 进度高频刷新（进度条在 worker 进度消息时 store.emit 已触发；这里兜底）
  const progTimer = setInterval(renderProgress, 400);

  function openSelfCheck() {
    const resultHost = h('div', { class: 'selfcheck-list' }, h('div', { class: 'selfcheck-loading' }, '正在运行几何断言…'));
    const close = modal('遮挡计算准确性自检', resultHost, h('div', { class: 'modal-foot-actions' }, button('关闭', () => close(), { class: 'btn-primary' })));
    setTimeout(() => {
      let items: SelfCheckItem[] = [];
      try {
        items = runSelfCheck();
      } catch (e) {
        items = [{ name: '自检执行异常', pass: false, detail: String(e) }];
      }
      const passed = items.filter((i) => i.pass).length;
      resultHost.innerHTML = '';
      resultHost.appendChild(h('div', { class: `selfcheck-summary ${passed === items.length ? 'all-pass' : 'has-fail'}` },
        `${passed}/${items.length} 项通过`));
      for (const it of items) {
        resultHost.appendChild(h('div', { class: `selfcheck-item ${it.pass ? 'pass' : 'fail'}` },
          h('span', { class: 'selfcheck-icon' }, it.pass ? '✓' : '✗'),
          h('div', { class: 'selfcheck-text' }, h('strong', {}, it.name), h('small', {}, it.detail))));
      }
    }, 60);
  }

  return () => {
    unsub();
    clearInterval(progTimer);
    mapView?.destroy();
    timeline?.destroy();
  };
};
