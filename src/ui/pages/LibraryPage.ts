// 页面 2：机位库 —— 机身与镜头录入（焦距范围/传感器/卡口/可装支撑），IndexedDB 持久化
import { h, modal, toast, button } from '../dom';
import { pageHeader, panel } from './common';
import { store } from '../../state/store';
import { deleteBody, deleteLens, resetEquipment, saveBody, saveLens } from '../../data/db';
import { SUPPORT_LABEL, type BodySpec, type LensSpec, type SupportType } from '../../core/types';
import type { RoutePageMount } from './types';

const SUPPORTS: SupportType[] = ['tripod', 'steadicam', 'jib', 'cable'];

export const mountLibraryPage: RoutePageMount = (root) => {
  const bodyList = h('div', { class: 'equip-table-wrap' });
  const lensList = h('div', { class: 'equip-table-wrap' });

  const renderBodies = () => {
    bodyList.innerHTML = '';
    const table = h('table', { class: 'data-table equip-table' },
      h('thead', {}, h('tr', {},
        h('th', {}, '机身'), h('th', {}, '品牌'), h('th', {}, '成像器宽'), h('th', {}, '卡口'), h('th', {}, '重量'), h('th', {}, '可装支撑'), h('th', { class: 'col-actions' }, ''))),
      h('tbody', {}, ...store.bodies.map((b) => h('tr', {},
        h('td', { class: 'equip-name' }, h('strong', {}, b.name), b.builtin ? h('span', { class: 'tag tag-builtin' }, '内置') : h('span', { class: 'tag tag-custom' }, '自录')),
        h('td', {}, b.brand),
        h('td', { class: 'mono' }, `${b.sensorWidthMm} mm`),
        h('td', {}, b.mount),
        h('td', { class: 'mono' }, `${b.weightKg} kg`),
        h('td', {}, h('div', { class: 'support-tags' }, ...SUPPORTS.map((s) =>
          h('span', { class: `support-tag ${b.supports.includes(s) ? 'yes' : 'no'}` }, SUPPORT_LABEL[s])))),
        h('td', { class: 'col-actions' }, b.builtin ? null : button('删除', async () => {
          await deleteBody(b.id);
          store.setEquipment(store.bodies.filter((x) => x.id !== b.id), store.lenses);
          toast(`已删除机身 ${b.name}`, 'ok');
        }, { class: 'btn-danger btn-sm' })),
      ))),
    );
    bodyList.appendChild(table);
  };

  const renderLenses = () => {
    lensList.innerHTML = '';
    const table = h('table', { class: 'data-table equip-table' },
      h('thead', {}, h('tr', {},
        h('th', {}, '镜头'), h('th', {}, '品牌'), h('th', {}, '焦距范围'), h('th', {}, '卡口'), h('th', { class: 'col-actions' }, ''))),
      h('tbody', {}, ...store.lenses.map((l) => h('tr', {},
        h('td', { class: 'equip-name' }, h('strong', {}, l.name), l.builtin ? h('span', { class: 'tag tag-builtin' }, '内置') : h('span', { class: 'tag tag-custom' }, '自录')),
        h('td', {}, l.brand),
        h('td', { class: 'mono' }, `${l.focalMinMm}–${l.focalMaxMm} mm`),
        h('td', {}, l.mount),
        h('td', { class: 'col-actions' }, l.builtin ? null : button('删除', async () => {
          await deleteLens(l.id);
          store.setEquipment(store.bodies, store.lenses.filter((x) => x.id !== l.id));
          toast(`已删除镜头 ${l.name}`, 'ok');
        }, { class: 'btn-danger btn-sm' })),
      ))),
    );
    lensList.appendChild(table);
  };

  const openBodyForm = () => {
    const name = h('input', { class: 'input', placeholder: '如：Sony HDC-3500' }) as HTMLInputElement;
    const brand = h('input', { class: 'input', placeholder: '如：Sony' }) as HTMLInputElement;
    const sensor = h('input', { class: 'input', type: 'number', value: '9.6', step: '0.1' }) as HTMLInputElement;
    const mount = h('input', { class: 'input', value: 'B4' }) as HTMLInputElement;
    const weight = h('input', { class: 'input', type: 'number', value: '3.5', step: '0.1' }) as HTMLInputElement;
    const supportChecks = SUPPORTS.map((s) => {
      const cb = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
      return h('label', { class: 'check-row' }, cb, SUPPORT_LABEL[s]);
    });
    const form = h('div', { class: 'form-grid' },
      field('机身名称', name), field('品牌', brand), field('成像器宽度 (mm，16:9)', sensor),
      field('镜头卡口', mount), field('重量 (kg)', weight),
      h('div', { class: 'form-field form-field-wide' }, h('span', { class: 'form-label' }, '可安装支撑方式'), h('div', { class: 'check-grid' }, ...supportChecks)),
    );
    const close = modal('录入机身', form, h('div', { class: 'modal-foot-actions' },
      button('取消', () => close(), { class: 'btn-ghost' }),
      button('保存到机位库', async () => {
        if (!name.value.trim()) { toast('请填写机身名称', 'warn'); return; }
        const supports = SUPPORTS.filter((_, i) => supportChecks[i].querySelector('input')!.checked);
        const body: BodySpec = {
          id: `BODY-CUSTOM-${Date.now().toString(36)}`,
          name: name.value.trim(), brand: brand.value.trim() || '自定义',
          sensorWidthMm: Number(sensor.value) || 9.6, mount: mount.value.trim() || 'B4',
          weightKg: Number(weight.value) || 0, supports,
        };
        await saveBody(body);
        store.setEquipment([...store.bodies, body], store.lenses);
        close();
        toast(`机身「${body.name}」已存入 IndexedDB`, 'ok');
      }, { class: 'btn-primary' }),
    ));
  };

  const openLensForm = () => {
    const name = h('input', { class: 'input', placeholder: '如：Fujinon UA22x8' }) as HTMLInputElement;
    const brand = h('input', { class: 'input', placeholder: '如：Fujinon' }) as HTMLInputElement;
    const fMin = h('input', { class: 'input', type: 'number', value: '8', step: '0.1' }) as HTMLInputElement;
    const fMax = h('input', { class: 'input', type: 'number', value: '176', step: '0.1' }) as HTMLInputElement;
    const mount = h('input', { class: 'input', value: 'B4' }) as HTMLInputElement;
    const form = h('div', { class: 'form-grid' },
      field('镜头名称', name), field('品牌', brand),
      field('焦距下限 (mm)', fMin), field('焦距上限 (mm)', fMax), field('卡口', mount),
    );
    const close = modal('录入镜头', form, h('div', { class: 'modal-foot-actions' },
      button('取消', () => close(), { class: 'btn-ghost' }),
      button('保存到机位库', async () => {
        const lo = Number(fMin.value);
        const hi = Number(fMax.value);
        if (!name.value.trim() || !(hi > lo)) { toast('请填写镜头名称且焦距上限大于下限', 'warn'); return; }
        const lens: LensSpec = {
          id: `LENS-CUSTOM-${Date.now().toString(36)}`,
          name: name.value.trim(), brand: brand.value.trim() || '自定义',
          focalMinMm: lo, focalMaxMm: hi, mount: mount.value.trim() || 'B4',
        };
        await saveLens(lens);
        store.setEquipment(store.bodies, [...store.lenses, lens]);
        close();
        toast(`镜头「${lens.name}」已存入 IndexedDB`, 'ok');
      }, { class: 'btn-primary' }),
    ));
  };

  const restoreDefault = () => {
    const close = modal('恢复默认机位库', h('p', { class: 'modal-text' }, '将清空你录入的自定义机身/镜头，并恢复系统内置的 5 款机身与 5 支镜头。当前方案中的机位引用不受影响（若引用了已删除的自定义设备，请重新选择）。'),
      h('div', { class: 'modal-foot-actions' },
        button('取消', () => close(), { class: 'btn-ghost' }),
        button('确认恢复', async () => {
          const eq = await resetEquipment();
          store.setEquipment(eq.bodies, eq.lenses);
          close();
          toast('机位库已恢复默认', 'ok');
        }, { class: 'btn-danger' }),
      ),
    );
  };

  const page = h('div', { class: 'page page-library' },
    pageHeader('机位库', '录入与管理摄像机机身、镜头及可安装支撑方式（三脚架 / 斯坦尼康 / 摇臂 / 索道）。数据保存在浏览器 IndexedDB，刷新与重开不丢失。', [
      button('＋ 录入机身', openBodyForm, { class: 'btn-primary' }),
      button('＋ 录入镜头', openLensForm, { class: 'btn-primary' }),
      button('恢复默认库', restoreDefault, { class: 'btn-ghost' }),
    ]),
    h('div', { class: 'page-body library-grid' },
      panel(`机身库（${store.bodies.length}）`, bodyList),
      panel(`镜头库（${store.lenses.length}）`, lensList),
      panel('焦距 ↔ 视场角说明', h('div', { class: 'doc-text' },
        h('p', {}, '系统按 水平视场角 = 2·arctan(成像器宽度 / (2·焦距)) 计算，并按 16:9 画幅换算垂直视场角；Worker 遮挡/覆盖计算与 Babylon 预览使用同一组参数，保证“所见即所算”。'),
        h('p', {}, '例：2/3″ B4 成像器宽 9.6mm，焦距 18mm → 水平 FOV ≈ 29.9°；全画幅 35.9mm、28mm → 水平 FOV ≈ 65.4°。'),
        h('p', {}, '每个机身记录其可安装的支撑方式；布置机位时可在四种支撑中选择，切换台与方案表会输出该信息。'),
      )),
    ),
  );
  root.appendChild(page);

  const unsub = store.subscribe(() => {
    renderBodies();
    renderLenses();
  });
  renderBodies();
  renderLenses();

  return () => unsub();
};

function field(label: string, input: HTMLElement): HTMLElement {
  return h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, label), input);
}
