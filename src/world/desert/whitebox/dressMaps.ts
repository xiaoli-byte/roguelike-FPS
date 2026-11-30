import type { DressConfig } from './dress';
import { DRESSING as D_1_1 } from './dressing/1-1';
import { DRESSING as D_1_2 } from './dressing/1-2';
import { DRESSING as D_1_3 } from './dressing/1-3';
import { DRESSING as D_1_4 } from './dressing/1-4';
import { DRESSING as D_1_A } from './dressing/1-A';

/**
 * 第一章五张图的地景装点（dress.ts），一图一个文件（dressing/<图>.ts）。坐标是白盒坐标（x 向东、z 向南）。
 * 每张图按主线的节拍排疏密：收口两侧、据点场地外沿、主线看过去的中景放成片的东西；据点中心、收口里面、高潮战前的安静路段留白。
 */
export const DRESS: Record<string, DressConfig> = { '1-1': D_1_1, '1-2': D_1_2, '1-3': D_1_3, '1-4': D_1_4, '1-A': D_1_A };
