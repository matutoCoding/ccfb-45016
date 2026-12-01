// 场馆图层 ID 列表（顺序与 VENUE_LAYERS 一致）
import { VENUE_LAYERS, type VenueLayerId } from '../core/venue';

export const LAYER_IDS: VenueLayerId[] = VENUE_LAYERS.map((l) => l.id);
