import type { DressConfig } from './dress';
import { DRESSING as D_1_4 } from './dressing/1-4';

/**
 * 手写白盒的地景装点（dress.ts），一图一个文件（dressing/<图>.ts）。坐标是白盒坐标（x 向东、z 向南）。
 * 现在只剩首领关 1-4；房间链的图（1-1 / 1-2 / 1-3 / 1-A）只开背风沙尾，不用这份配置（rooms/build.ts）。
 */
export const DRESS: Record<string, DressConfig> = { '1-4': D_1_4 };
