// Web Worker：视锥覆盖 + 逐帧遮挡全量计算（与主线程同一份 core 代码）
import { analyzeAll } from '../core/analysis';
import type { AnalyzeRequest } from '../core/types';

// 不依赖 DOM/lib 冲突的 self 访问方式
const scope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<AnalyzeRequest>) => void) | null;
  postMessage: (msg: unknown) => void;
};

scope.onmessage = (ev) => {
  const req = ev.data;
  if (!req || req.type !== 'analyze') return;
  try {
    const result = analyzeAll(
      req.rigs,
      req.tracking,
      req.occluders,
      req.gridStep,
      req.bodies,
      req.lenses,
      (p) => {
        scope.postMessage({ id: req.id, type: 'progress', stage: p.stage, pct: p.pct });
      },
    );
    scope.postMessage({ id: req.id, type: 'result', result });
  } catch (err) {
    scope.postMessage({
      id: req.id,
      type: 'error',
      message: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err),
    });
  }
};
