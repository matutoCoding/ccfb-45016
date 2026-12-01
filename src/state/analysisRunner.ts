// 分析任务控制器：调用 Worker 客户端写入 store；自动导播逻辑
import { analysisClient } from './workerClient';
import { store } from './store';
import { getOccluders } from '../core/venue';
import { buildBasis, classifyPoint } from '../core/cameraMath';
import { traceRay } from '../core/occlusion';
import type { AnalysisResult } from '../core/types';

let running = false;

/** 运行全量覆盖/遮挡分析（Worker）。force 可强制重算 */
export async function runAnalysis(force = false, gridStep?: number): Promise<AnalysisResult | null> {
  if (running) return store.analysis;
  if (store.analysis && !store.analysisDirty && !force && gridStep === undefined) return store.analysis;
  running = true;
  store.analysisGridStep = gridStep ?? store.analysisGridStep;
  store.setAnalysisRunning();
  try {
    const result = await analysisClient.analyze(
      {
        rigs: store.rigs,
        tracking: store.tracking,
        occluders: getOccluders(),
        gridStep: store.analysisGridStep,
        bodies: store.bodies,
        lenses: store.lenses,
      },
      (stage, pct) => store.setAnalysisProgress(stage, pct),
    );
    store.setAnalysisResult(result);
    return result;
  } catch (e) {
    console.error('[analysis] 失败', e);
    store.setAnalysisError(e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    running = false;
  }
}

/** 启动后自动跑一次分析（结果过期时各页面也可手动重跑） */
export function autoRunAnalysis(): void {
  setTimeout(() => {
    runAnalysis(false).catch((e) => console.warn(e));
  }, 800);
}

/**
 * 自动导播：按当前球位置为每个启用机位打分 ——
 * 球在视锥内、视线未被遮挡、距离适中者得分最高，定时切出。
 */
export function startAutoDirectorLoop(): () => void {
  const timer = setInterval(() => {
    if (!store.autoDirector) return;
    const f = Math.max(0, Math.min(store.tracking.frameCount - 1, Math.round(store.time * store.tracking.fps)));
    const ball = {
      x: store.tracking.ball.xs[f],
      y: store.tracking.ball.ys[f],
      z: store.tracking.ball.zs[f],
    };
    let bestId: string | null = null;
    let bestScore = -Infinity;
    for (const rig of store.rigs) {
      if (!rig.enabled) continue;
      const body = store.bodies.find((b) => b.id === rig.bodyId);
      const lens = store.lenses.find((l) => l.id === rig.lensId);
      const basis = buildBasis(rig, 16 / 9, body, lens);
      const cls = classifyPoint(basis, ball);
      if (!cls.inside) continue;
      const hit = traceRay(basis.pos, ball, getOccluders());
      let score = 100 - cls.depth * 1.2;
      if (hit) score -= hit.occluder.category === 'basket' ? 200 : 120;
      // 长焦特写优先用于篮下球，广角优先用于中场
      if (ball.y < 2.5 && Math.abs(ball.z) > 10) score += rig.focalMm * 0.15;
      if (score > bestScore) {
        bestScore = score;
        bestId = rig.id;
      }
    }
    if (bestId && bestId !== store.programId) {
      store.setPreview(bestId);
      store.cut();
    }
  }, 2600);
  return () => clearInterval(timer);
}
