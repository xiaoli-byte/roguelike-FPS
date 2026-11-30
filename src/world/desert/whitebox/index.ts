import type { WhiteboxSpec } from './types';
import { WB_1_1 } from './maps/1-1';
import { WB_1_2 } from './maps/1-2';
import { WB_1_3 } from './maps/1-3';
import { WB_1_4 } from './maps/1-4';
import { WB_1_A } from './maps/1-A';
import { applyEdits, type MapEdits } from './edits';
import { dressWhitebox, mapDress } from './dress';
import { DRESS } from './dressMaps';
import { IDENTITY_MAPPER, compactWhitebox, type CompactMapper } from './compact';
import { COMPACT, compactEnabled } from './compactMaps';
import { EDITS as EDITS_1_1 } from './edits/1-1';
import { EDITS as EDITS_1_2 } from './edits/1-2';
import { EDITS as EDITS_1_3 } from './edits/1-3';
import { EDITS as EDITS_1_4 } from './edits/1-4';
import { EDITS as EDITS_1_A } from './edits/1-A';

const HAND: Record<string, WhiteboxSpec> = {
  [WB_1_1.id]: WB_1_1, [WB_1_2.id]: WB_1_2, [WB_1_3.id]: WB_1_3, [WB_1_4.id]: WB_1_4, [WB_1_A.id]: WB_1_A,
};

/** 按图号现算现存的表（地景装点要先盖一遍地形，不在模块载入时把五张图都算掉；Object.entries 照常能遍历） */
function lazy<T>(ids: string[], make: (id: string) => T): Record<string, T> {
  const out = {} as Record<string, T>, cache = new Map<string, T>();
  for (const id of ids) {
    Object.defineProperty(out, id, {
      enumerable: true,
      get: (): T => {
        if (!cache.has(id)) cache.set(id, make(id));
        return cache.get(id)!;
      },
    });
  }
  return out;
}

/** 压缩过的白盒（compact.ts；还没装点）+ 坐标换算；`compact=0` / WB_COMPACT=0 时就是手写的原尺寸 */
const COMPACTED = lazy(Object.keys(HAND), id => compactEnabled()
  ? compactWhitebox(HAND[id], COMPACT[id])
  : { spec: HAND[id], mapper: IDENTITY_MAPPER, dropped: [] as string[] });
export const COMPACT_WHITEBOXES: Record<string, WhiteboxSpec> = lazy(Object.keys(HAND), id => COMPACTED[id].spec);
/** 这张图的坐标换算（原坐标 → 压缩后）：按原坐标写的配置（redo/maps.ts、redo/fxMaps.ts）用它换算 */
export const compactMapper = (id: string): CompactMapper => (id in HAND ? COMPACTED[id].mapper : IDENTITY_MAPPER);
/** 压缩时删掉的件（叠在一起的小道具），给检查脚本看 */
export const compactDropped = (id: string): string[] => (id in HAND ? COMPACTED[id].dropped : []);

/**
 * 地图编辑器（map-editor.html）用：手写的白盒 → 压缩 → 地景装点（dress.ts，不叠编辑器的改动）和各图的改动档。
 * 下面的 WHITEBOXES = 两者叠好的结果，编辑档在 edits/<图>.ts（编辑器存盘时整份重写），叠法见 edits.ts
 */
export const RAW_WHITEBOXES: Record<string, WhiteboxSpec> = lazy(Object.keys(HAND), id => dressWhitebox(COMPACTED[id].spec, mapDress(DRESS[id], COMPACTED[id].mapper)));
export const MAP_EDITS: Record<string, MapEdits> = {
  [WB_1_1.id]: EDITS_1_1, [WB_1_2.id]: EDITS_1_2, [WB_1_3.id]: EDITS_1_3, [WB_1_4.id]: EDITS_1_4, [WB_1_A.id]: EDITS_1_A,
};

/**
 * 第一章白盒登记表（纯数据，不依赖 three）。检视页 desert-lab.html?map=1-1、探针 scripts/desert/whitebox-probe.mjs、
 * 测试 tests/desert-whitebox.test.mjs 都从这里取。每张图 = 手写白盒（maps/）→ 压缩（compact.ts）→ 地景装点（dress.ts）→ 编辑器改动（edits/）
 */
export const WHITEBOXES: Record<string, WhiteboxSpec> = lazy(Object.keys(HAND), id => applyEdits(RAW_WHITEBOXES[id], MAP_EDITS[id]));

export { buildTerrain, sunVector, allSites, type WbTerrain, type ResolvedBlock } from './terrain';
export { probeWhitebox, formatReport, WhiteboxProbe, type ProbeReport, type RouteReport } from './probe';
export { WB_COLORS, WB_METRICS, type WhiteboxSpec, type WbSite, type V2, type V3 } from './types';
export { WB_ASSETS, type WbAsset } from './assets';
