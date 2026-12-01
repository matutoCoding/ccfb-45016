// 分析 Worker 客户端：优先 Web Worker，Worker 不可用时回退主线程计算
import { analyzeAll } from '../core/analysis';
import type { AnalysisResult, AnalyzeRequest, BodySpec, CameraRig, LensSpec, Occluder, TrackingData } from '../core/types';

export interface AnalyzePayload {
  rigs: CameraRig[];
  tracking: TrackingData;
  occluders: Occluder[];
  gridStep: number;
  bodies: BodySpec[];
  lenses: LensSpec[];
}

interface Pending {
  resolve: (r: AnalysisResult) => void;
  reject: (e: unknown) => void;
  onProgress?: (stage: string, pct: number) => void;
}

export class AnalysisWorkerClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerFailed) return null;
    try {
      this.worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as
          | { id: number; type: 'progress'; stage: string; pct: number }
          | { id: number; type: 'result'; result: AnalysisResult }
          | { id: number; type: 'error'; message: string };
        const p = this.pending.get(msg.id);
        if (!p) return;
        if (msg.type === 'progress') p.onProgress?.(msg.stage, msg.pct);
        else if (msg.type === 'result') {
          this.pending.delete(msg.id);
          p.resolve(msg.result);
        } else {
          this.pending.delete(msg.id);
          p.reject(new Error(msg.message));
        }
      };
      this.worker.onerror = (e) => {
        // Worker 加载/运行失败：让所有在途请求回退主线程
        this.workerFailed = true;
        const pendings = [...this.pending.entries()];
        this.pending.clear();
        for (const [, p] of pendings) p.reject(new Error(e.message || 'worker error'));
        try {
          this.worker?.terminate();
        } catch {
          /* noop */
        }
        this.worker = null;
      };
      return this.worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  analyze(payload: AnalyzePayload, onProgress?: (stage: string, pct: number) => void): Promise<AnalysisResult> {
    const worker = this.ensureWorker();
    if (!worker) return this.runOnMain(payload, onProgress);

    const id = this.nextId++;
    const req: AnalyzeRequest = { id, type: 'analyze', ...payload };
    return new Promise<AnalysisResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      try {
        worker.postMessage(req);
      } catch (err) {
        this.pending.delete(id);
        reject(err);
      }
    }).catch((err) => {
      // Worker 路径失败（如序列化/脚本错误）→ 主线程兜底，保证功能可用
      console.warn('[analysis] worker 失败，回退主线程计算:', err);
      this.workerFailed = true;
      return this.runOnMain(payload, onProgress);
    });
  }

  /** 主线程兜底（分块让出事件循环，进度回调仍有效） */
  private async runOnMain(payload: AnalyzePayload, onProgress?: (stage: string, pct: number) => void): Promise<AnalysisResult> {
    await new Promise((r) => setTimeout(r, 30));
    return analyzeAll(
      payload.rigs,
      payload.tracking,
      payload.occluders,
      payload.gridStep,
      payload.bodies,
      payload.lenses,
      onProgress ? (p) => onProgress(p.stage, p.pct) : undefined,
    );
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}

export const analysisClient = new AnalysisWorkerClient();
