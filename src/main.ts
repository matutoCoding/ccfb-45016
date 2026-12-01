// 应用入口：装配外壳、路由、状态恢复、时钟、自动分析与自动导播
import './styles.css';
import { buildShell } from './ui/shell';
import { startRouter } from './ui/router';
import { PAGE_MOUNTS } from './ui/pages';
import { store } from './state/store';
import { autoRunAnalysis, startAutoDirectorLoop } from './state/analysisRunner';
import { ensureDefaultPlan } from './data/db';
import { installDebugApi } from './debug';

async function boot(): Promise<void> {
  installDebugApi();
  const shell = buildShell();

  // 路由：页面挂载到 #page-root，切换时自动清理（Canvas 由 Stage 单例持有并重新挂载）
  startRouter(PAGE_MOUNTS, shell.pageRoot, (route) => shell.setActive(route));

  // 回放时钟
  store.startClock();

  // 从 IndexedDB 恢复设备库与草稿；确保内置方案存在
  await store.hydrate();
  ensureDefaultPlan().catch((e) => console.warn('[db] 默认方案初始化失败', e));

  // 启动后自动跑一次全量遮挡分析（Worker）
  autoRunAnalysis();

  // 自动导播循环（仅在用户开启时生效）
  startAutoDirectorLoop();

  // 移除启动占位
  const bootEl = document.getElementById('boot-splash');
  bootEl?.remove();

  console.log(
    '%c转播机位规划系统已启动%c  window.__CAM_PLAN__ 可用于自动化验证（waitForAnalysis / getBasketEvents / fps）',
    'color:#4f9dff;font-weight:bold',
    'color:inherit',
  );
}

boot().catch((err) => {
  console.error('[boot] 启动失败', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<div style="padding:40px;color:#ff8080;font-family:sans-serif">应用启动失败：${String(err?.message ?? err)}</div>`;
  }
});
