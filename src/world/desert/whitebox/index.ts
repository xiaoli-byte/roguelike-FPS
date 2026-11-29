import type { WhiteboxSpec } from './types';
import { WB_1_1 } from './maps/1-1';
import { WB_1_2 } from './maps/1-2';
import { WB_1_3 } from './maps/1-3';
import { WB_1_4 } from './maps/1-4';
import { WB_1_A } from './maps/1-A';
import { applyEdits } from './edits';
import { EDITS as EDITS_1_1 } from './edits/1-1';
import { EDITS as EDITS_1_2 } from './edits/1-2';
import { EDITS as EDITS_1_3 } from './edits/1-3';
import { EDITS as EDITS_1_4 } from './edits/1-4';
import { EDITS as EDITS_1_A } from './edits/1-A';

/**
 * 第一章白盒登记表（纯数据，不依赖 three）。检视页 desert-lab.html?map=1-1、探针 scripts/desert/whitebox-probe.mjs、
 * 测试 tests/desert-whitebox.test.mjs 都从这里取。
 */
export const WHITEBOXES: Record<string, WhiteboxSpec> = {
  [WB_1_1.id]: applyEdits(WB_1_1, EDITS_1_1),
  [WB_1_2.id]: applyEdits(WB_1_2, EDITS_1_2),
  [WB_1_3.id]: applyEdits(WB_1_3, EDITS_1_3),
  [WB_1_4.id]: applyEdits(WB_1_4, EDITS_1_4),
  [WB_1_A.id]: applyEdits(WB_1_A, EDITS_1_A),
};

/**
 * 地图编辑器（map-editor.html）用：手写的白盒（不叠改动）和各图的改动档。上面的 WHITEBOXES = 两者叠好的结果，
 * 编辑档在 edits/<图>.ts（编辑器存盘时整份重写），叠法见 edits.ts
 */
export const RAW_WHITEBOXES: Record<string, WhiteboxSpec> = {
  [WB_1_1.id]: WB_1_1, [WB_1_2.id]: WB_1_2, [WB_1_3.id]: WB_1_3, [WB_1_4.id]: WB_1_4, [WB_1_A.id]: WB_1_A,
};
export const MAP_EDITS = {
  [WB_1_1.id]: EDITS_1_1, [WB_1_2.id]: EDITS_1_2, [WB_1_3.id]: EDITS_1_3, [WB_1_4.id]: EDITS_1_4, [WB_1_A.id]: EDITS_1_A,
};

export { buildTerrain, sunVector, allSites, type WbTerrain, type ResolvedBlock } from './terrain';
export { probeWhitebox, formatReport, WhiteboxProbe, type ProbeReport, type RouteReport } from './probe';
export { WB_COLORS, WB_METRICS, type WhiteboxSpec, type WbSite, type V2, type V3 } from './types';
export { WB_ASSETS, type WbAsset } from './assets';
