// 页面共享类型：页面挂载函数
import type { PageCleanup } from '../router';

export type RoutePageMount = (root: HTMLElement) => PageCleanup | void;
