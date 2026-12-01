// 页面 3：机位布置 —— 3D 拖拽摆机位/指向，焦距/指向/支撑调整，画中画实时画面
import { h, button, toast } from '../dom';
import { pageHeader, panel, supportBadge } from './common';
import { getStage } from '../../babylon/Stage';
import { store } from '../../state/store';
import { navigate } from '../router';
import { buildBasis, anglesFromTarget, targetFromAngles } from '../../core/cameraMath';
import { liveFrameStatus } from '../../core/analysis';
import { getOccluders } from '../../core/venue';
import { SUPPORT_LABEL, type SupportType } from '../../core/types';
import { formatTime } from '../../core/vec';
import type { RoutePageMount } from './types';

export const mountPlacementPage: RoutePageMount = (root) => {
  // ---------- 左侧机位列表 ----------
  const rigList = h('div', { class: 'rig-list' });

  const renderRigList = () => {
    rigList.innerHTML = '';
    for (const rig of store.rigs) {
      const active = rig.id === store.selectedCameraId;
      const card = h('div', {
        class: `rig-card ${active ? 'active' : ''} ${rig.enabled ? '' : 'disabled'}`,
        onClick: () => store.selectCamera(rig.id),
      },
        h('span', { class: 'rig-color-bar', style: { background: rig.color } }),
        h('div', { class: 'rig-card-main' },
          h('div', { class: 'rig-card-title' }, h('strong', {}, rig.code), h('span', { class: 'rig-card-name' }, rig.name)),
          h('div', { class: 'rig-card-meta' }, supportBadge(rig.support), h('span', { class: 'rig-focal mono' }, `${rig.focalMm}mm`)),
        ),
        h('button', {
          class: `rig-enable ${rig.enabled ? 'on' : ''}`,
          title: rig.enabled ? '点击停用（不参与预览/分析）' : '点击启用',
          onClick: (e: Event) => {
            e.stopPropagation();
            store.updateRig(rig.id, { enabled: !rig.enabled });
          },
        }, rig.enabled ? '●' : '○'),
      );
      rigList.appendChild(card);
    }
  };

  const leftPanel = panel('机位列表', h('div', { class: 'rig-list-wrap' }, rigList), {
    class: 'rig-list-panel',
    actions: [
      button('＋', () => {
        store.addRig();
        toast('已添加新机位，可在右侧调整参数并在场景中拖拽', 'ok');
      }, { class: 'btn-primary btn-sm', title: '新增机位' }),
    ],
  });
  const leftFooter = h('div', { class: 'rig-list-footer' },
    button('复制所选', () => { store.duplicateRig(store.selectedCameraId); }, { class: 'btn-ghost btn-sm' }),
    button('删除所选', () => {
      const rig = store.getSelectedRig();
      if (store.rigs.length <= 1) { toast('至少保留一个机位', 'warn'); return; }
      store.removeRig(rig.id);
      toast(`已删除 ${rig.code}`, 'ok');
    }, { class: 'btn-danger btn-sm' }),
    button('恢复默认六机位', () => { store.resetRigsToDefault(); toast('已恢复默认六机位方案', 'ok'); }, { class: 'btn-ghost btn-sm' }),
  );
  leftPanel.appendChild(leftFooter);

  // ---------- 中央舞台 ----------
  const stageSlot = h('div', { class: 'stage-slot' });
  const pipChip = h('div', { class: 'pip-chip' });
  const pipFrame = h('div', { class: 'pip-frame' }, pipChip);
  const stageHint = h('div', { class: 'stage-hint edit-hint' },
    '拖拽相机模型移动位置 · 拖拽彩色目标球调整指向 · 右侧滑块精调 · 右下角为所选机位实时画面');
  const stageWrap = h('div', { class: 'stage-wrap' }, stageSlot, pipFrame, stageHint);

  // ---------- 右侧属性面板（随选中机位重建） ----------
  const propsHost = h('div', { class: 'props-host' });
  const occlHost = h('div', { class: 'live-occl' });

  let bindings: Array<{ el: HTMLInputElement | HTMLSelectElement; key: string; fmt?: (v: number) => string; label?: HTMLElement }> = [];
  let lastSelected = '';

  const addSlider = (opts: {
    label: string; min: number; max: number; step: number; value: number;
    onInput: (v: number) => void; fmt?: (v: number) => string; accent?: string;
  }) => {
    const val = h('span', { class: 'slider-val mono' }, opts.fmt ? opts.fmt(opts.value) : String(opts.value));
    const input = h('input', {
      type: 'range', class: 'slider', min: opts.min, max: opts.max, step: opts.step, value: opts.value,
      style: { accentColor: opts.accent ?? '#4f9dff' },
      onInput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        val.textContent = opts.fmt ? opts.fmt(v) : String(v);
        opts.onInput(v);
      },
    }) as HTMLInputElement;
    bindings.push({ el: input, key: 'range', fmt: opts.fmt, label: val });
    return h('label', { class: 'slider-row' }, h('span', { class: 'slider-label' }, opts.label), h('span', { class: 'slider-control' }, input, val));
  };

  const renderProps = () => {
    const rig = store.getSelectedRig();
    propsHost.innerHTML = '';
    bindings = [];
    const lens = store.lenses.find((l) => l.id === rig.lensId);
    const body = store.bodies.find((b) => b.id === rig.bodyId);
    const basis = buildBasis(rig, 16 / 9, body, lens);
    const ang = anglesFromTarget(rig.position, rig.target);
    const aimDist = Math.hypot(rig.target.x - rig.position.x, rig.target.y - rig.position.y, rig.target.z - rig.position.z);

    const nameInput = h('input', { class: 'input', value: rig.name, placeholder: '机位名称',
      onInput: (e: Event) => store.updateRig(rig.id, { name: (e.target as HTMLInputElement).value }) }) as HTMLInputElement;
    const purposeInput = h('textarea', { class: 'input textarea', rows: 2, placeholder: '用途说明',
      onInput: (e: Event) => store.updateRig(rig.id, { purpose: (e.target as HTMLTextAreaElement).value }) }) as HTMLTextAreaElement;
    purposeInput.value = rig.purpose;

    const bodySel = h('select', { class: 'select', onChange: (e: Event) => {
      const bodyId = (e.target as HTMLSelectElement).value;
      const b = store.bodies.find((x) => x.id === bodyId);
      const currentLens = store.lenses.find((l) => l.id === rig.lensId);
      const lensOk = currentLens && b?.supports.includes(rig.support) ? true : true;
      store.updateRig(rig.id, { bodyId, ...(lensOk ? {} : {}) });
      if (b && !b.supports.includes(rig.support)) {
        toast(`该机身通常不安装${SUPPORT_LABEL[rig.support]}，请确认支撑方式`, 'warn');
      }
    } }, ...store.bodies.map((b) => h('option', { value: b.id, selected: b.id === rig.bodyId ? true : undefined }, `${b.brand} ${b.name}`))) as HTMLSelectElement;
    bodySel.value = rig.bodyId;

    const lensSel = h('select', { class: 'select', onChange: (e: Event) => {
      const lensId = (e.target as HTMLSelectElement).value;
      const l = store.lenses.find((x) => x.id === lensId);
      const focal = l ? Math.min(Math.max(rig.focalMm, l.focalMinMm), l.focalMaxMm) : rig.focalMm;
      store.updateRig(rig.id, { lensId, focalMm: focal });
    } }, ...store.lenses.map((l) => h('option', { value: l.id, selected: l.id === rig.lensId ? true : undefined }, `${l.brand} ${l.name} (${l.focalMinMm}-${l.focalMaxMm}mm)`))) as HTMLSelectElement;
    lensSel.value = rig.lensId;

    const supportSel = h('select', { class: 'select', onChange: (e: Event) => store.updateRig(rig.id, { support: (e.target as HTMLSelectElement).value as SupportType }) },
      ...(Object.keys(SUPPORT_LABEL) as SupportType[]).map((s) => h('option', { value: s, selected: s === rig.support ? true : undefined }, SUPPORT_LABEL[s]))) as HTMLSelectElement;
    supportSel.value = rig.support;

    const focalMin = lens?.focalMinMm ?? 4;
    const focalMax = lens?.focalMaxMm ?? 200;
    const focalSlider = addSlider({
      label: `焦距（${focalMin}–${focalMax}mm）`, min: focalMin, max: focalMax, step: 0.1, value: rig.focalMm, accent: rig.color,
      fmt: (v) => `${v.toFixed(1)}mm`,
      onInput: (v) => store.updateRig(rig.id, { focalMm: v }),
    });
    const fovReadout = h('div', { class: 'fov-readout mono' },
      `水平 FOV ${basis.hfovDeg.toFixed(1)}° · 垂直 ${basis.vfovDeg.toFixed(1)}° · 传感器 ${basis.sensorWidthMm}mm`);

    const posX = addSlider({ label: '位置 X（左右，米）', min: -21, max: 21, step: 0.1, value: rig.position.x, fmt: (v) => v.toFixed(1), onInput: (v) => store.updateRig(rig.id, { position: { ...rig.position, x: v } }) });
    const posY = addSlider({ label: '位置 Y（高度，米）', min: 0.5, max: 14, step: 0.1, value: rig.position.y, fmt: (v) => v.toFixed(1), onInput: (v) => store.updateRig(rig.id, { position: { ...rig.position, y: v } }) });
    const posZ = addSlider({ label: '位置 Z（前后，米）', min: -19, max: 19, step: 0.1, value: rig.position.z, fmt: (v) => v.toFixed(1), onInput: (v) => store.updateRig(rig.id, { position: { ...rig.position, z: v } }) });

    const yawSlider = addSlider({ label: '指向方位角 yaw', min: -180, max: 180, step: 0.5, value: ang.yawDeg, fmt: (v) => `${v.toFixed(0)}°`, onInput: (v) => {
      const t = targetFromAngles(rig.position, v, ang.pitchDeg, aimDist);
      store.updateRig(rig.id, { target: { x: +t.x.toFixed(2), y: +t.y.toFixed(2), z: +t.z.toFixed(2) } });
    } });
    const pitchSlider = addSlider({ label: '指向俯仰 pitch', min: -45, max: 30, step: 0.5, value: ang.pitchDeg, fmt: (v) => `${v.toFixed(0)}°`, onInput: (v) => {
      const t = targetFromAngles(rig.position, ang.yawDeg, v, aimDist);
      store.updateRig(rig.id, { target: { x: +t.x.toFixed(2), y: +t.y.toFixed(2), z: +t.z.toFixed(2) } });
    } });

    const heightPresets = h('div', { class: 'preset-row' },
      ...([['三脚架 1.6m', 1.6], ['斯坦尼康 1.7m', 1.7], ['摇臂 3.2m', 3.2], ['索道 12m', 12]] as Array<[string, number]>).map(([label, y]) =>
        button(label, () => store.updateRig(rig.id, { position: { ...rig.position, y } }), { class: 'btn-ghost btn-sm' })));

    const aimPickBtn = button('🎯 点击场地设置指向', () => {
      store.aimPickMode = !store.aimPickMode;
      store.emit();
      if (store.aimPickMode) toast('请在 3D 视图中点击球场任意位置作为指向点', 'info');
    }, { class: 'btn-warn btn-block' });
    aimPickBtn.dataset.role = 'aim-pick';

    const previewBtn = button('▶ 在画面预览页打开此机位', () => navigate('preview'), { class: 'btn-primary btn-block' });

    const enableRow = h('label', { class: 'check-row check-row-lg' },
      (() => { const cb = h('input', { type: 'checkbox', checked: rig.enabled ? true : undefined,
        onChange: (e: Event) => store.updateRig(rig.id, { enabled: (e.target as HTMLInputElement).checked }) }) as HTMLInputElement; return cb; })(),
      '启用该机位（参与六机位预览与分析）');

    propsHost.append(
      h('div', { class: 'prop-group' }, h('span', { class: 'prop-group-title' }, '基本信息'),
        field('机位名称', nameInput), field('用途', purposeInput), enableRow),
      h('div', { class: 'prop-group' }, h('span', { class: 'prop-group-title' }, '设备与支撑'),
        field('机身', bodySel), field('镜头', lensSel), field('安装方式', supportSel), heightPresets),
      h('div', { class: 'prop-group' }, h('span', { class: 'prop-group-title' }, '镜头与指向'),
        focalSlider, fovReadout,
        posX, posY, posZ, yawSlider, pitchSlider, aimPickBtn),
      h('div', { class: 'prop-group' }, h('span', { class: 'prop-group-title' }, '实时遮挡状态（当前回放时刻）'), occlHost),
      previewBtn,
    );
    lastSelected = rig.id;
    updateOcclusionStatus();
  };

  function field(label: string, input: HTMLElement): HTMLElement {
    return h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, label), input);
  }

  function syncValues(): void {
    const rig = store.getSelectedRig();
    if (lastSelected !== rig.id) {
      renderProps();
      renderRigList();
      return;
    }
    // 同步滑块（3D 拖拽/外部变更），避免打断正在拖动的控件
    const ang = anglesFromTarget(rig.position, rig.target);
    const lens = store.lenses.find((l) => l.id === rig.lensId);
    const ranges = propsHost.querySelectorAll<HTMLInputElement>('input[type=range]');
    const vals = [rig.focalMm, rig.position.x, rig.position.y, rig.position.z, ang.yawDeg, ang.pitchDeg];
    ranges.forEach((input, i) => {
      if (document.activeElement !== input && vals[i] !== undefined) {
        input.value = String(vals[i]);
        const label = bindings[i]?.label;
        if (label && bindings[i]?.fmt) label.textContent = bindings[i].fmt!(vals[i]);
      }
    });
    const aimBtn = propsHost.querySelector<HTMLButtonElement>('[data-role=aim-pick]');
    if (aimBtn) aimBtn.classList.toggle('btn-active', store.aimPickMode);
    updateOcclusionStatus();
  }

  function updateOcclusionStatus(): void {
    const rig = store.getSelectedRig();
    const f = Math.max(0, Math.min(store.tracking.frameCount - 1, Math.round(store.time * store.tracking.fps)));
    let results;
    const cam = store.analysis?.cameras.find((c) => c.cameraId === rig.id);
    if (cam) {
      const P = store.tracking.players.length;
      results = store.tracking.players.map((p, i) => ({
        code: cam.timeline.vis[f * P + i] as number,
        blockerIndex: cam.timeline.blocker[f * P + i],
      }));
    } else {
      results = liveFrameStatus(rig, store.tracking, f, getOccluders(), store.bodies, store.lenses)
        .map((r) => ({ code: r.code, blockerIndex: r.blockerIndex }));
    }
    const blocked = results
      .map((r, i) => ({ r, p: store.tracking.players[i] }))
      .filter((x) => x.r.code >= 2);
    const partial = results.filter((r) => r.code === 4).length;
    occlHost.innerHTML = '';
    const summary = h('div', { class: `occl-summary ${blocked.length ? 'has-block' : 'ok'}` },
      blocked.length ? `⛔ 当前 ${blocked.length} 名球员上半身被遮挡` : '✅ 当前时刻所选机位视野内无遮挡',
      h('span', { class: 'occl-time mono' }, formatTime(store.time)));
    occlHost.appendChild(summary);
    if (blocked.length) {
      const list = h('div', { class: 'occl-list' }, ...blocked.slice(0, 6).map(({ r, p }) => {
        const occ = r.blockerIndex > 0 ? getOccluders()[r.blockerIndex - 1] : null;
        return h('div', { class: 'occl-row' },
          h('span', { class: `occl-code code-${r.code}` }, r.code === 2 ? '篮架' : '遮挡'),
          h('span', { class: 'occl-player' }, `#${p.jersey} ${p.name}`),
          h('span', { class: 'occl-by' }, occ?.label ?? '未知'));
      }));
      occlHost.appendChild(list);
    } else if (partial) {
      occlHost.appendChild(h('div', { class: 'occl-partial' }, `另有 ${partial} 名球员下肢/局部被挡`));
    }
  }

  // ---------- 页面骨架 ----------
  const rightPanel = panel('机位参数', propsHost, { class: 'props-panel' });
  const page = h('div', { class: 'page page-placement' },
    pageHeader('机位布置', '在场馆中拖动机位与指向球，调整机身/镜头/焦距与支撑方式；右下角画中画为所选机位的 16:9 实时画面，与 Worker 视锥参数严格一致。'),
    h('div', { class: 'page-body placement-layout' }, leftPanel, stageWrap, rightPanel),
  );
  root.appendChild(page);

  renderRigList();
  renderProps();

  const stage = getStage();
  stage.setMode('edit');
  stage.attach(stageSlot);

  // PIP 边框/标签对齐
  let pipRaf = 0;
  const alignPip = () => {
    const snap = stage.getLayoutSnapshot();
    if (snap.pip) {
      pipFrame.style.display = 'block';
      pipFrame.style.left = `${snap.pip.left}px`;
      pipFrame.style.top = `${snap.pip.top}px`;
      pipFrame.style.width = `${snap.pip.width}px`;
      pipFrame.style.height = `${snap.pip.height}px`;
      const rig = store.getSelectedRig();
      pipChip.textContent = `${rig.code} · 实时画面 ${rig.focalMm.toFixed(1)}mm`;
      pipChip.style.background = rig.color;
    } else {
      pipFrame.style.display = 'none';
    }
    pipRaf = requestAnimationFrame(alignPip);
  };
  pipRaf = requestAnimationFrame(alignPip);

  const unsub = store.subscribe(() => {
    renderRigList();
    syncValues();
  });
  const unTick = store.onTick(() => updateOcclusionStatus());

  return () => {
    cancelAnimationFrame(pipRaf);
    unsub();
    unTick();
  };
};
