// 暴露给自动化冒烟测试 / 控制台的只读+操作 API（window.__CAM_PLAN__）
import { store } from './state/store';
import { getStage } from './babylon/Stage';
import { runAnalysis } from './state/analysisRunner';
import { runSelfCheck } from './core/selfcheck';
import { navigate, parseHash } from './ui/router';
import { PAGE_MOUNTS } from './ui/pages';

export function installDebugApi(): void {
  const api = {
    version: '1.0.0',
    store,
    getStage,
    navigate,
    route: () => parseHash(),
    mounts: PAGE_MOUNTS,
    runAnalysis: (force = true) => runAnalysis(force),
    runSelfCheck,
    getEvents: () => store.analysis?.cameras.flatMap((c) => c.events) ?? [],
    getBasketEvents: () => (store.analysis?.cameras ?? []).flatMap((c) => c.events.filter((e) => e.category === 'basket')),
    seek: (t: number) => store.seek(t),
    play: () => store.play(),
    pause: () => store.pause(),
    fps: () => store.perf,
    /** 冒烟测试用：等待分析完成 */
    waitForAnalysis: async (timeoutMs = 60000) => {
      const t0 = Date.now();
      while (store.analysisStatus !== 'done' && Date.now() - t0 < timeoutMs) {
        if (store.analysisStatus === 'error') throw new Error(store.analysisError);
        await new Promise((r) => setTimeout(r, 200));
      }
      if (store.analysisStatus !== 'done') throw new Error('analysis timeout');
      return store.analysis;
    },
  };
  (window as unknown as { __CAM_PLAN__: typeof api }).__CAM_PLAN__ = api;
}
