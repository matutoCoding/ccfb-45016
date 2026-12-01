// 页面 1：场馆（按图纸建模的 3D 总览 + 图层开关 + 视角预设 + 图纸信息）
import { h } from '../dom';
import { pageHeader, panel } from './common';
import { getStage } from '../../babylon/Stage';
import { store } from '../../state/store';
import { VENUE_NAME, VENUE_SUBTITLE, VENUE_LAYERS, getOccluders } from '../../core/venue';
import { OCCLUDER_CATEGORY_LABEL } from '../../core/types';
import type { RoutePageMount } from './types';

export const mountVenuePage: RoutePageMount = (root) => {
  const stageSlot = h('div', { class: 'stage-slot venue-stage' });

  const layerList = h('div', { class: 'layer-list' });
  const renderLayers = () => {
    layerList.innerHTML = '';
    const counts = new Map<string, number>();
    for (const o of getOccluders()) counts.set(o.category, (counts.get(o.category) ?? 0) + 1);
    for (const layer of VENUE_LAYERS) {
      const on = store.layers[layer.id];
      const row = h('button', {
        class: `layer-row ${on ? 'on' : ''}`,
        onClick: () => {
          store.toggleLayer(layer.id);
        },
      },
        h('span', { class: `layer-switch ${on ? 'on' : ''}` }, h('span', { class: 'layer-switch-knob' })),
        h('span', { class: 'layer-meta' },
          h('strong', {}, layer.name),
          h('small', {}, layer.desc)),
      );
      layerList.appendChild(row);
    }
    const catPanel = h('div', { class: 'occluder-counts' },
      ...(Object.keys(OCCLUDER_CATEGORY_LABEL) as Array<keyof typeof OCCLUDER_CATEGORY_LABEL>).map((c) =>
        h('div', { class: 'occ-count-row' },
          h('span', { class: `occ-cat-dot cat-${c}` }),
          h('span', {}, OCCLUDER_CATEGORY_LABEL[c]),
          h('b', {}, String(counts.get(c) ?? 0))),
      ),
    );
    layerList.appendChild(catPanel);
  };
  renderLayers();
  const unsub = store.subscribe(renderLayers);

  const viewBtns: Array<[string, 'overview' | 'top' | 'sideline-west' | 'sideline-east' | 'behind-plus' | 'behind-minus']> = [
    ['西侧高位全景', 'overview'],
    ['俯视', 'top'],
    ['西侧场边', 'sideline-west'],
    ['东侧场边', 'sideline-east'],
    ['东端篮后', 'behind-plus'],
    ['西端篮后', 'behind-minus'],
  ];
  const viewPanel = panel('预设视角', h('div', { class: 'view-btn-grid' },
    ...viewBtns.map(([label, name]) => h('button', {
      class: 'btn btn-ghost btn-sm',
      onClick: () => getStage().setVenueView(name),
    }, label))));

  const infoPanel = panel('图纸参数', h('div', { class: 'spec-list' },
    specRow('场馆', VENUE_NAME),
    specRow('图纸说明', VENUE_SUBTITLE),
    specRow('场地尺寸', '28.0 × 15.0 m（FIBA 标准）'),
    specRow('篮筐高度', '3.05 m'),
    specRow('看台', '长边 12 排 × 2 侧 / 端线 6 排 × 2 端'),
    specRow('中央大屏', '6.8 × 3.4 × 6.8 m 吊斗四面屏'),
    specRow('LED 广告板', '边线 2 块 + 底线 2 块'),
    specRow('遮挡体总数', `${getOccluders().length} 个（与 Worker 计算同源）`),
  ));

  const hint = h('div', { class: 'stage-hint' }, '🖱 左键拖拽旋转 · 滚轮缩放 · 右键平移');

  const sidebar = h('aside', { class: 'page-sidebar' }, infoPanel, panel('场馆图层', layerList), viewPanel);
  const stageWrap = h('div', { class: 'stage-wrap' }, stageSlot, hint);

  const page = h('div', { class: 'page page-venue' },
    pageHeader('场馆总览', '按测试图纸 1:1 建模：场地标线、阶梯看台与观众、两套篮架、中央吊斗大屏、LED 广告板与灯光马道。画面中的遮挡体与覆盖分析 Worker 使用同一份几何数据。'),
    h('div', { class: 'page-body stage-layout' }, stageWrap, sidebar),
  );
  root.appendChild(page);

  const stage = getStage();
  stage.setMode('venue');
  stage.attach(stageSlot);
  stage.setVenueView('overview');

  return () => {
    unsub();
  };
};

function specRow(k: string, v: string): HTMLElement {
  return h('div', { class: 'spec-row' }, h('span', { class: 'spec-k' }, k), h('span', { class: 'spec-v' }, v));
}
