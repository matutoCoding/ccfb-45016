// 页面注册表
import type { RouteId, PageMount } from '../router';
import { mountVenuePage } from './VenuePage';
import { mountLibraryPage } from './LibraryPage';
import { mountPlacementPage } from './PlacementPage';
import { mountPreviewPage } from './PreviewPage';
import { mountCoveragePage } from './CoveragePage';
import { mountSwitcherPage } from './SwitcherPage';
import { mountPlansPage } from './PlansPage';

export const PAGE_MOUNTS: Record<RouteId, PageMount> = {
  venue: mountVenuePage,
  library: mountLibraryPage,
  placement: mountPlacementPage,
  preview: mountPreviewPage,
  coverage: mountCoveragePage,
  switcher: mountSwitcherPage,
  plans: mountPlansPage,
};
