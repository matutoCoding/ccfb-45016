// 页面 7：方案 —— 机位表（位置/镜头/用途/覆盖）、方案保存/载入/删除（IndexedDB）、CSV/JSON 导出
import { h, button, toast, modal, downloadText, csvCell } from '../dom';
import { pageHeader, panel, emptyHint } from './common';
import { store } from '../../state/store';
import { deletePlan, listPlans, savePlan } from '../../data/db';
import { SUPPORT_LABEL, type PlanRecord } from '../../core/types';
import type { RoutePageMount } from './types';

export const mountPlansPage: RoutePageMount = (root) => {
  let loadedPlanId: string | null = null;
  let plans: PlanRecord[] = [];

  const nameInput = h('input', { class: 'input', value: store.planName, placeholder: '方案名称',
    onInput: (e: Event) => { store.planName = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
  const descInput = h('textarea', { class: 'input textarea', rows: 2, placeholder: '方案说明',
    onInput: (e: Event) => { store.planDescription = (e.target as HTMLTextAreaElement).value; } }) as HTMLTextAreaElement;
  descInput.value = store.planDescription;

  const sheetHost = h('div', { class: 'sheet-table-wrap' });
  const plansHost = h('div', { class: 'plan-list' });
  const dbInfo = h('div', { class: 'db-info mono' }, 'IndexedDB · 数据库 cam-planner-db · stores: plans / bodies / lenses / kv');

  // ---------- 机位表 ----------
  const renderSheet = () => {
    sheetHost.innerHTML = '';
    const camOf = (id: string) => store.analysis?.cameras.find((c) => c.cameraId === id);
    const rows = store.rigs.map((rig, i) => {
      const lens = store.lenses.find((l) => l.id === rig.lensId);
      const body = store.bodies.find((b) => b.id === rig.bodyId);
      const ca = camOf(rig.id);
      return h('tr', { class: rig.enabled ? '' : 'row-disabled' },
        h('td', { class: 'mono' }, String(i + 1)),
        h('td', {}, h('span', { class: 'sheet-code', style: { color: rig.color, borderColor: rig.color } }, rig.code)),
        h('td', { class: 'sheet-name' }, h('strong', {}, rig.name), h('small', {}, rig.purpose)),
        h('td', {}, body?.name ?? rig.bodyId),
        h('td', {}, lens?.name ?? rig.lensId, h('small', { class: 'mono' }, `${lens?.focalMinMm ?? '?'}–${lens?.focalMaxMm ?? '?'}mm · 当前 ${rig.focalMm}mm`)),
        h('td', {}, SUPPORT_LABEL[rig.support]),
        h('td', { class: 'mono coords', html: `X ${rig.position.x.toFixed(1)}<br>Y ${rig.position.y.toFixed(1)}<br>Z ${rig.position.z.toFixed(1)}` }),
        h('td', { class: 'mono coords', html: `X ${rig.target.x.toFixed(1)}<br>Y ${rig.target.y.toFixed(1)}<br>Z ${rig.target.z.toFixed(1)}` }),
        h('td', { class: 'mono' }, ca ? `${(ca.stats.coveragePct * 100).toFixed(0)}%` : '–'),
        h('td', {}, rig.enabled ? h('span', { class: 'badge badge-ok' }, '启用') : h('span', { class: 'badge badge-muted' }, '停用')),
      );
    });
    const table = h('table', { class: 'data-table sheet-table' },
      h('thead', {}, h('tr', {},
        h('th', {}, '#'), h('th', {}, '机位号'), h('th', {}, '名称 / 用途'), h('th', {}, '机身'),
        h('th', {}, '镜头 / 焦距'), h('th', {}, '安装'), h('th', {}, '位置 (m)'), h('th', {}, '指向 (m)'),
        h('th', {}, '覆盖率'), h('th', {}, '状态'))),
      h('tbody', {}, ...rows),
    );
    sheetHost.appendChild(table);
  };

  const buildCsv = (): string => {
    const header = ['机位号', '名称', '用途', '机身', '镜头', '焦距下限mm', '焦距上限mm', '当前焦距mm', '支撑方式', '位置X', '位置Y', '位置Z', '指向X', '指向Y', '指向Z', '覆盖率%', '启用'];
    const lines = [header.map(csvCell).join(',')];
    for (const rig of store.rigs) {
      const lens = store.lenses.find((l) => l.id === rig.lensId);
      const body = store.bodies.find((b) => b.id === rig.bodyId);
      const ca = store.analysis?.cameras.find((c) => c.cameraId === rig.id);
      lines.push([
        rig.code, rig.name, rig.purpose, body?.name ?? rig.bodyId, lens?.name ?? rig.lensId,
        lens?.focalMinMm ?? '', lens?.focalMaxMm ?? '', rig.focalMm, SUPPORT_LABEL[rig.support],
        rig.position.x.toFixed(2), rig.position.y.toFixed(2), rig.position.z.toFixed(2),
        rig.target.x.toFixed(2), rig.target.y.toFixed(2), rig.target.z.toFixed(2),
        ca ? (ca.stats.coveragePct * 100).toFixed(1) : '', rig.enabled ? '是' : '否',
      ].map(csvCell).join(','));
    }
    return '﻿' + lines.join('\r\n');
  };

  const exportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    downloadText(`机位表-${store.planName.replace(/[\\/:*?"<>|\s]+/g, '_')}-${stamp}.csv`, buildCsv(), 'text/csv');
    toast('机位表 CSV 已导出（可用 Excel 打开）', 'ok');
  };

  const exportJson = () => {
    const plan = store.toPlanRecord(loadedPlanId ?? 'PLAN-EXPORT');
    downloadText(`机位方案-${plan.name}.json`, JSON.stringify(plan, null, 2), 'application/json');
    toast('方案 JSON 已导出', 'ok');
  };

  const copyTsv = async () => {
    const tsv = store.rigs.map((r) => [r.code, r.name, r.purpose, SUPPORT_LABEL[r.support], r.focalMm,
      `${r.position.x.toFixed(1)},${r.position.y.toFixed(1)},${r.position.z.toFixed(1)}`].join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      toast('机位表已复制到剪贴板', 'ok');
    } catch {
      downloadText('机位表.tsv', tsv, 'text/tab-separated-values');
      toast('剪贴板不可用，已改为下载 TSV', 'warn');
    }
  };

  // ---------- 方案库 ----------
  const refreshPlans = async () => {
    plans = await listPlans();
    plansHost.innerHTML = '';
    if (plans.length === 0) {
      plansHost.appendChild(emptyHint('方案库为空。填写方案名称后点击“保存方案”。'));
      return;
    }
    for (const p of plans) {
      const isLoaded = p.id === loadedPlanId;
      const card = h('div', { class: `plan-card ${isLoaded ? 'loaded' : ''}` },
        h('div', { class: 'plan-card-main' },
          h('strong', {}, p.name),
          h('small', {}, `${p.rigs.length} 个机位 · 更新于 ${new Date(p.updatedAt).toLocaleString('zh-CN', { hour12: false })}`),
          h('p', { class: 'plan-card-desc' }, p.description)),
        h('div', { class: 'plan-card-actions' },
          button(isLoaded ? '● 当前载入' : '载入', () => {
            store.loadPlanRecord(p);
            loadedPlanId = p.id;
            nameInput.value = p.name;
            descInput.value = p.description;
            toast(`已载入方案「${p.name}」`, 'ok');
            renderAll();
          }, { class: isLoaded ? 'btn-primary btn-sm' : 'btn-ghost btn-sm' }),
          button('删除', () => confirmDelete(p), { class: 'btn-danger btn-sm' }),
        ),
      );
      plansHost.appendChild(card);
    }
  };

  const confirmDelete = (p: PlanRecord) => {
    const close = modal('删除方案', h('p', { class: 'modal-text' }, `确定删除方案「${p.name}」？此操作不可恢复（不影响当前编辑中的机位）。`),
      h('div', { class: 'modal-foot-actions' },
        button('取消', () => close(), { class: 'btn-ghost' }),
        button('确认删除', async () => {
          await deletePlan(p.id);
          if (loadedPlanId === p.id) loadedPlanId = null;
          close();
          await refreshPlans();
          toast('方案已删除', 'ok');
        }, { class: 'btn-danger' })));
  };

  const saveCurrent = async (asNew: boolean) => {
    let id = loadedPlanId;
    let name = nameInput.value.trim() || store.planName;
    if (asNew || !id) {
      id = `PLAN-${Date.now().toString(36).toUpperCase()}`;
    }
    store.planName = name;
    const record = store.toPlanRecord(id, name);
    record.description = descInput.value;
    await savePlan(record);
    loadedPlanId = id;
    toast(`方案「${name}」已保存到 IndexedDB`, 'ok');
    await refreshPlans();
  };

  const saveBtn = button('💾 保存方案', () => saveCurrent(false), { class: 'btn-primary' });
  const saveAsBtn = button('另存为新方案', () => saveCurrent(true), { class: 'btn-ghost' });

  const editorPanel = panel('方案信息', h('div', { class: 'plan-editor' },
    h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, '方案名称'), nameInput),
    h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, '方案说明'), descInput),
    h('div', { class: 'btn-row wrap' }, saveBtn, saveAsBtn),
    dbInfo,
  ), { class: 'plan-editor-panel' });

  const sheetPanel = panel(`机位表（${store.rigs.length} 个机位）`, sheetHost, {
    class: 'sheet-panel',
    actions: [
      button('复制表格', copyTsv, { class: 'btn-ghost btn-sm' }),
      button('导出 CSV', exportCsv, { class: 'btn-ghost btn-sm' }),
      button('导出 JSON', exportJson, { class: 'btn-ghost btn-sm' }),
    ],
  });

  const plansPanel = panel('已保存方案（IndexedDB）', plansHost, { class: 'plans-panel' });

  const page = h('div', { class: 'page page-plans' },
    pageHeader('方案与机位表', '汇总每个机位的编号、位置、镜头焦距、安装方式与用途，导出机位表交付导演组与摄像团队；方案可保存到浏览器 IndexedDB 并随时载入。'),
    h('div', { class: 'page-body plans-layout' },
      h('div', { class: 'plans-main' }, editorPanel, sheetPanel),
      plansPanel),
  );
  root.appendChild(page);

  const renderAll = () => { renderSheet(); void refreshPlans(); };
  const unsub = store.subscribe(() => renderSheet());
  renderSheet();
  refreshPlans();

  return () => unsub();
};
