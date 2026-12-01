// 全局比赛回放传输条（底部常驻，时间状态跨页面共享）
import { h } from './dom';
import { store } from '../state/store';
import { formatTime } from '../core/vec';

export function buildTransportBar(): HTMLElement {
  const playBtn = h('button', {
    class: 'transport-play',
    title: '播放/暂停（空格）',
    onClick: () => store.togglePlay(),
  }, '▶') as HTMLButtonElement;

  const timeLabel = h('span', { class: 'transport-time mono' }, formatTime(0)) as HTMLSpanElement;
  const durationLabel = h('span', { class: 'transport-duration mono' }, `/ ${formatTime(store.duration, false)}`);

  const slider = h('input', {
    type: 'range',
    class: 'transport-slider',
    min: 0,
    max: store.duration,
    step: 0.1,
    value: 0,
    'aria-label': '比赛时间轴',
    onInput: (e: Event) => {
      store.seek(Number((e.target as HTMLInputElement).value));
    },
  }) as HTMLInputElement;

  const speedWrap = h('div', { class: 'speed-group' });
  const speeds = [0.5, 1, 2];
  const speedBtns = speeds.map((s) => {
    const b = h('button', {
      class: `speed-btn ${store.speed === s ? 'active' : ''}`,
      onClick: () => {
        store.setSpeed(s);
        speedBtns.forEach((bb, i) => bb.classList.toggle('active', speeds[i] === store.speed));
      },
    }, `${s}×`);
    return b;
  });
  speedWrap.append(...speedBtns);

  const dataTag = h('span', { class: 'transport-data-tag' }, '跟踪数据 10:00 · 10Hz · 10 名球员 + 球');

  const bar = h('div', { class: 'transport-bar' },
    playBtn,
    timeLabel,
    slider,
    durationLabel,
    speedWrap,
    dataTag,
  );

  const sync = () => {
    playBtn.textContent = store.playing ? '❚❚' : '▶';
    playBtn.classList.toggle('playing', store.playing);
    timeLabel.textContent = formatTime(store.time);
    if (document.activeElement !== slider) slider.value = String(store.time);
  };
  store.onTick(sync);
  store.subscribe(sync);
  sync();

  // 空格播放/暂停（不在输入框聚焦时）
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      store.togglePlay();
    }
  };
  window.addEventListener('keydown', onKey);

  return bar;
}
