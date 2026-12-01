// 页面 4：画面预览 —— 所选机位的 16:9 实时画面（Babylon 视口与 Worker 视锥同源），
// 镜头/焦距/灯光/大屏反光实时调节，当前时刻球员遮挡状态名单。
import { h, button } from '../dom';
import { pageHeader, panel } from './common';
import { getStage } from '../../babylon/Stage';
import { store } from '../../state/store';
import { navigate } from '../router';
import { buildBasis } from '../../core/cameraMath';
import { liveFrameStatus } from '../../core/analysis';
import { getOccluders } from '../../core/venue';
import { formatTime } from '../../core/vec';
import { SUPPORT_LABEL, type LightingState, type SupportType } from '../../core/types';
import type { RoutePageMount } from './types';

export const mountPreviewPage: RoutePageMount = (root) => {
  // ---------- 左：机位轨 ----------
  const rail = h('div', { class: 'preview-rail' });
  const renderRail = () => {
    rail.innerHTML = '';
    for (const rig of store.rigs) {
      const active = rig.id === store.selectedCameraId;
      const dot = h('span', { class: 'rail-occl-dot', dataset: { rig: rig.id } });
      const item = h('button', {
        class: `rail-item ${active ? 'active' : ''} ${rig.enabled ? '' : 'is-off'}`,
        onClick: () => store.selectCamera(rig.id),
      },
        h('span', { class: 'rail-color', style: { background: rig.color } }),
        h('span', { class: 'rail-text' },
          h('strong', {}, rig.code),
          h('small', {}, rig.name)),
        dot,
      );
      rail.appendChild(item);
    }
  };
  renderRail();
  const railPanel = panel('机位选择', rail, { class: 'rail-panel' });

  // ---------- 中：画面 + HUD ----------
  const stageSlot = h('div', { class: 'stage-slot' });
  const hudTl = h('div', { class: 'hud hud-tl' });
  const hudTr = h('div', { class: 'hud hud-tr' }, h('span', { class: 'rec-dot' }), h('span', { class: 'hud-time mono' }));
  const hudBl = h('div', { class: 'hud hud-bl mono' });
  const hudBr = h('div', { class: 'hud hud-br mono fps-hud' });
  const hud = h('div', { class: 'hud-layer' }, hudTl, hudTr, hudBl, hudBr);
  const stageWrap = h('div', { class: 'stage-wrap preview-stage-wrap' }, stageSlot, hud);

  // ---------- 右：控制 ----------
  const focalVal = h('span', { class: 'slider-val mono' });
  const focalInput = h('input', {
    type: 'range', class: 'slider', min: 4, max: 200, step: 0.1, value: 18,
    style: { accentColor: '#4f9dff' },
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      focalVal.textContent = `${v.toFixed(1)}mm`;
      store.updateRig(store.selectedCameraId, { focalMm: v });
    },
  }) as HTMLInputElement;
  const lensInfo = h('div', { class: 'fov-readout mono' });

  const bodySel = h('select', { class: 'select', onChange: (e: Event) => store.updateRig(store.selectedCameraId, { bodyId: (e.target as HTMLSelectElement).value }) },
    ...store.bodies.map((b) => h('option', { value: b.id }, `${b.brand} ${b.name}`))) as HTMLSelectElement;
  const lensSel = h('select', { class: 'select', onChange: (e: Event) => {
    const id = (e.target as HTMLSelectElement).value;
    const l = store.lenses.find((x) => x.id === id);
    const rig = store.getSelectedRig();
    store.updateRig(rig.id, { lensId: id, focalMm: l ? Math.min(Math.max(rig.focalMm, l.focalMinMm), l.focalMaxMm) : rig.focalMm });
  } }, ...store.lenses.map((l) => h('option', { value: l.id }, `${l.brand} ${l.name}`))) as HTMLSelectElement;
  const supportSel = h('select', { class: 'select', onChange: (e: Event) => store.updateRig(store.selectedCameraId, { support: (e.target as HTMLSelectElement).value as SupportType }) },
    ...(Object.keys(SUPPORT_LABEL) as SupportType[]).map((s) => h('option', { value: s }, SUPPORT_LABEL[s]))) as HTMLSelectElement;

  // 灯光控制
  const lightOnCb = h('input', { type: 'checkbox', checked: store.lighting.lightsOn ? true : undefined,
    onChange: (e: Event) => store.setLighting({ lightsOn: (e.target as HTMLInputElement).checked }) }) as HTMLInputElement;
  const intensityVal = h('span', { class: 'slider-val mono' }, `${store.lighting.arenaIntensity.toFixed(2)}×`);
  const intensityInput = h('input', { type: 'range', class: 'slider', min: 0.2, max: 1.6, step: 0.05, value: store.lighting.arenaIntensity,
    onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); intensityVal.textContent = `${v.toFixed(2)}×`; store.setLighting({ arenaIntensity: v }); } }) as HTMLInputElement;
  const screenVal = h('span', { class: 'slider-val mono' }, `${Math.round(store.lighting.screenPower * 100)}%`);
  const screenInput = h('input', { type: 'range', class: 'slider', min: 0, max: 1, step: 0.05, value: store.lighting.screenPower,
    onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); screenVal.textContent = `${Math.round(v * 100)}%`; store.setLighting({ screenPower: v }); } }) as HTMLInputElement;
  const colorSwatches = ['#3aa0ff', '#ff5d5d', '#38e1c6', '#ffb020', '#b07cff'];
  const colorRow = h('div', { class: 'swatch-row' }, ...colorSwatches.map((c) => h('button', {
    class: `swatch ${store.lighting.screenColor === c ? 'active' : ''}`,
    style: { background: c },
    title: c,
    onClick: () => store.setLighting({ screenColor: c }),
  })));
  const contentSeg = h('div', { class: 'segmented' },
    ...([['score', '比分'], ['replay', '回放'], ['ad', '广告']] as Array<[LightingState['screenContent'], string]>).map(([id, label]) =>
      h('button', { class: `seg-btn ${store.lighting.screenContent === id ? 'active' : ''}`, onClick: () => store.setLighting({ screenContent: id }) }, label)));
  const reflCb = h('input', { type: 'checkbox', checked: store.lighting.reflection ? true : undefined,
    onChange: (e: Event) => store.setLighting({ reflection: (e.target as HTMLInputElement).checked }) }) as HTMLInputElement;

  const occlList = h('div', { class: 'preview-occl-list' });

  const controlsPanel = panel('镜头与灯光', h('div', { class: 'prop-stack' },
    h('div', { class: 'prop-group' },
      h('span', { class: 'prop-group-title' }, '镜头'),
      h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, '机身'), bodySel),
      h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, '镜头'), lensSel),
      h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, '支撑'), supportSel),
      h('label', { class: 'slider-row' }, h('span', { class: 'slider-label' }, '焦距'), h('span', { class: 'slider-control' }, focalInput, focalVal)),
      lensInfo),
    h('div', { class: 'prop-group' },
      h('span', { class: 'prop-group-title' }, '球馆灯光与大屏'),
      h('label', { class: 'check-row check-row-lg' }, lightOnCb, '球馆灯光开启'),
      h('label', { class: 'slider-row' }, h('span', { class: 'slider-label' }, '灯光强度'), h('span', { class: 'slider-control' }, intensityInput, intensityVal)),
      h('label', { class: 'slider-row' }, h('span', { class: 'slider-label' }, '大屏亮度'), h('span', { class: 'slider-control' }, screenInput, screenVal)),
      h('span', { class: 'form-label' }, '大屏反光颜色'), colorRow,
      h('span', { class: 'form-label' }, '大屏内容'), contentSeg,
      h('label', { class: 'check-row check-row-lg' }, reflCb, '地板大屏反光'),
    ),
    h('div', { class: 'btn-row' },
      button('📊 覆盖分析', () => navigate('coverage'), { class: 'btn-ghost btn-block' }),
      button('🎛 切换台模式', () => navigate('switcher'), { class: 'btn-primary btn-block' }),
    ),
  ), { class: 'preview-controls-panel' });

  const occlPanel = panel('当前画面球员状态', occlList, { class: 'preview-occl-panel' });

  const rightCol = h('div', { class: 'preview-side' }, controlsPanel, occlPanel);

  const page = h('div', { class: 'page page-preview' },
    pageHeader('画面预览', '所选机位的转播画面实时渲染：拖动焦距/指向（在布置页）或调节灯光，画面立即变化。画面视锥与遮挡判定和 Worker 分析完全同源。'),
    h('div', { class: 'page-body preview-layout' }, railPanel, stageWrap, rightCol),
  );
  root.appendChild(page);

  const stage = getStage();
  stage.setMode('preview');
  stage.attach(stageSlot);

  // ---------- 同步 ----------
  const syncControls = () => {
    const rig = store.getSelectedRig();
    const lens = store.lenses.find((l) => l.id === rig.lensId);
    const body = store.bodies.find((b) => b.id === rig.bodyId);
    const basis = buildBasis(rig, 16 / 9, body, lens);
    focalInput.min = String(lens?.focalMinMm ?? 4);
    focalInput.max = String(lens?.focalMaxMm ?? 200);
    if (document.activeElement !== focalInput) focalInput.value = String(rig.focalMm);
    focalVal.textContent = `${rig.focalMm.toFixed(1)}mm`;
    lensInfo.textContent = `水平 FOV ${basis.hfovDeg.toFixed(1)}° / 垂直 ${basis.vfovDeg.toFixed(1)}° · 传感器 ${basis.sensorWidthMm}mm`;
    if (document.activeElement !== bodySel) bodySel.value = rig.bodyId;
    if (document.activeElement !== lensSel) lensSel.value = rig.lensId;
    if (document.activeElement !== supportSel) supportSel.value = rig.support;
    hudTl.innerHTML = '';
    hudTl.appendChild(h('div', { class: 'hud-cam', style: { color: rig.color } }, `${rig.code} · ${rig.name}`));
    hudTl.appendChild(h('div', { class: 'hud-purpose' }, rig.purpose));
    hudBl.textContent = `${rig.support ? SUPPORT_LABEL[rig.support] : ''} · ${rig.focalMm.toFixed(1)}mm · HFOV ${basis.hfovDeg.toFixed(1)}°`;
    renderOcclList();
    // 轨道遮挡点
    const f = Math.round(store.time * store.tracking.fps);
    for (const r of store.rigs) {
      const dot = rail.querySelector<HTMLElement>(`.rail-occl-dot[data-rig="${r.id}"]`);
      if (!dot) continue;
      const cam = store.analysis?.cameras.find((c) => c.cameraId === r.id);
      let blocked = false;
      if (cam) {
        const P = store.tracking.players.length;
        for (let i = 0; i < P; i++) if (cam.timeline.vis[f * P + i] === 2) { blocked = true; break; }
      }
      dot.classList.toggle('warn', blocked);
    }
  };

  const renderOcclList = () => {
    const rig = store.getSelectedRig();
    const f = Math.max(0, Math.min(store.tracking.frameCount - 1, Math.round(store.time * store.tracking.fps)));
    let results;
    const cam = store.analysis?.cameras.find((c) => c.cameraId === rig.id);
    if (cam) {
      const P = store.tracking.players.length;
      results = store.tracking.players.map((p, i) => ({ code: cam.timeline.vis[f * P + i] as number, bi: cam.timeline.blocker[f * P + i] }));
    } else {
      results = liveFrameStatus(rig, store.tracking, f, getOccluders(), store.bodies, store.lenses).map((r) => ({ code: r.code, bi: r.blockerIndex }));
    }
    occlList.innerHTML = '';
    for (let i = 0; i < store.tracking.players.length; i++) {
      const p = store.tracking.players[i];
      const r = results[i];
      const occ = r.bi > 0 ? getOccluders()[r.bi - 1] : null;
      const label = r.code === 0 ? '视锥外' : r.code === 1 ? '可见' : r.code === 2 ? '篮架遮挡' : r.code === 3 ? '物体遮挡' : '局部遮挡';
      const row = h('div', { class: `occl-chip code-${r.code}` },
        h('span', { class: 'occl-chip-player' }, `#${p.jersey} ${p.name}`),
        h('span', { class: 'occl-chip-state' }, label),
        occ ? h('span', { class: 'occl-chip-by' }, occ.label) : null);
      occlList.appendChild(row);
    }
  };

  // HUD 高频刷新（时间/FPS）
  let hudRaf = 0;
  const hudLoop = () => {
    const t = hudTr.querySelector('.hud-time');
    if (t) t.textContent = `${formatTime(store.time)} · 16:9`;
    hudBr.textContent = `FPS ${store.perf.fps || '--'} · 渲染 ${store.perf.renderMs ? store.perf.renderMs.toFixed(1) : '--'}ms · 质量 ×${store.perf.scale.toFixed(2)}`;
    hudRaf = requestAnimationFrame(hudLoop);
  };
  hudRaf = requestAnimationFrame(hudLoop);

  const unsub = store.subscribe(() => { renderRail(); syncControls(); });
  const unTick = store.onTick(() => {
    const t = hudTr.querySelector('.hud-time');
    if (t) t.textContent = `${formatTime(store.time)} · 16:9`;
    renderOcclList();
  });
  syncControls();

  return () => {
    cancelAnimationFrame(hudRaf);
    unsub();
    unTick();
  };
};
