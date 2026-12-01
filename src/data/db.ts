// IndexedDB 持久层：方案库 + 机位库（机身/镜头）+ 草稿/设置 KV
import { DEFAULT_BODIES, DEFAULT_LENSES, defaultPlanRecord } from '../data/catalog';
import type { BodySpec, LensSpec, PlanRecord } from '../core/types';

const DB_NAME = 'cam-planner-db';
const DB_VERSION = 1;
const STORE_PLANS = 'plans';
const STORE_BODIES = 'bodies';
const STORE_LENSES = 'lenses';
const STORE_KV = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PLANS)) db.createObjectStore(STORE_PLANS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_BODIES)) db.createObjectStore(STORE_BODIES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_LENSES)) db.createObjectStore(STORE_LENSES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

const getAll = <T>(store: string): Promise<T[]> => tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
const putRec = <T>(store: string, rec: T): Promise<IDBValidKey> => tx(store, 'readwrite', (s) => s.put(rec as never));
const delRec = (store: string, id: string): Promise<undefined> => tx(store, 'readwrite', (s) => s.delete(id));
const getRec = <T>(store: string, id: string): Promise<T | undefined> => tx<T | undefined>(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);

// ---------------- 方案 ----------------

export async function listPlans(): Promise<PlanRecord[]> {
  const plans = await getAll<PlanRecord>(STORE_PLANS);
  return plans.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const savePlan = (plan: PlanRecord): Promise<IDBValidKey> => putRec(STORE_PLANS, plan);
export const deletePlan = (id: string): Promise<void> => delRec(STORE_PLANS, id);
export const getPlan = (id: string): Promise<PlanRecord | undefined> => getRec<PlanRecord>(STORE_PLANS, id);

// ---------------- 设备库 ----------------

export async function loadBodies(): Promise<BodySpec[]> {
  const rows = await getAll<BodySpec>(STORE_BODIES);
  if (rows.length === 0) {
    await Promise.all(DEFAULT_BODIES.map((b) => putRec(STORE_BODIES, b)));
    return structuredClone(DEFAULT_BODIES);
  }
  // 合并新增的内置种子（版本升级时补齐）
  const ids = new Set(rows.map((r) => r.id));
  const missing = DEFAULT_BODIES.filter((b) => !ids.has(b.id));
  await Promise.all(missing.map((b) => putRec(STORE_BODIES, b)));
  return [...rows, ...structuredClone(missing)];
}

export async function loadLenses(): Promise<LensSpec[]> {
  const rows = await getAll<LensSpec>(STORE_LENSES);
  if (rows.length === 0) {
    await Promise.all(DEFAULT_LENSES.map((l) => putRec(STORE_LENSES, l)));
    return structuredClone(DEFAULT_LENSES);
  }
  const ids = new Set(rows.map((r) => r.id));
  const missing = DEFAULT_LENSES.filter((l) => !ids.has(l.id));
  await Promise.all(missing.map((l) => putRec(STORE_LENSES, l)));
  return [...rows, ...structuredClone(missing)];
}

export const saveBody = (b: BodySpec): Promise<IDBValidKey> => putRec(STORE_BODIES, b);
export const saveLens = (l: LensSpec): Promise<IDBValidKey> => putRec(STORE_LENSES, l);
export const deleteBody = (id: string): Promise<void> => delRec(STORE_BODIES, id);
export const deleteLens = (id: string): Promise<void> => delRec(STORE_LENSES, id);

export async function resetEquipment(): Promise<{ bodies: BodySpec[]; lenses: LensSpec[] }> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([STORE_BODIES, STORE_LENSES], 'readwrite');
    t.objectStore(STORE_BODIES).clear();
    t.objectStore(STORE_LENSES).clear();
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
  await Promise.all([...DEFAULT_BODIES.map((b) => putRec(STORE_BODIES, b)), ...DEFAULT_LENSES.map((l) => putRec(STORE_LENSES, l))]);
  return { bodies: structuredClone(DEFAULT_BODIES), lenses: structuredClone(DEFAULT_LENSES) };
}

// ---------------- KV（草稿 / 设置，store 无 keyPath，用显式键） ----------------

export async function kvGetValue<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE_KV, 'readonly');
    const req = t.objectStore(STORE_KV).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function kvSetValue(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_KV, 'readwrite');
    t.objectStore(STORE_KV).put(value, key);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/** 首次启动：确保默认方案记录存在（方案页可见内置方案） */
export async function ensureDefaultPlan(): Promise<PlanRecord> {
  const existing = await getPlan('PLAN-DEFAULT-01');
  if (existing) return existing;
  const plan = defaultPlanRecord();
  await savePlan(plan);
  return plan;
}
