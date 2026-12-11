import type { WhiteboxSpec } from './types';
import { WB_1_4 } from './maps/1-4';
import { applyEdits, type MapEdits } from './edits';
import { dressWhitebox, mapDress } from './dress';
import { DRESS } from './dressMaps';
import { IDENTITY_MAPPER, compactWhitebox, type CompactMapper } from './compact';
import { COMPACT, compactEnabled } from './compactMaps';
import { RECIPES } from '../rooms/generate';
import { buildStage } from '../rooms/build';
import { onRoomsSeed, stageSeed } from '../rooms/active';
import { EDITS as EDITS_1_4 } from './edits/1-4';

/**
 * 手写白盒：只剩首领关 1-4（露天鸣沙山月牙泉）。1-1 / 1-2 / 1-3 / 1-A 的手写大图 2026-12-11 删了（不做大世界；旧版在 tag open-world-final），
 * 这几张图一律是房间链（rooms/）。
 */
const HAND: Record<string, WhiteboxSpec> = { [WB_1_4.id]: WB_1_4 };

/** 这张图走房间链（rooms/）：有配方的图（1-1 / 1-2 / 1-3 / 1-A） */
export const roomsStage = (id: string): boolean => id in RECIPES;
/**
 * 房间链拼出来的图（拼好的 + 装点过的）：名字、氛围、太阳、风照配方（RECIPES[图].look）；摆件是模块按种子摆的，装点只开背风沙尾。
 * 拼完跑一遍探针：主线不通 / 窄于 4 m / 有入场点走不到的，换一个盐重拼，最多 8 次——实测四张图 × 60 个种子都是一次过，这一层只是兜底，
 * 保证进游戏的图一定走得通
 */
const roomsBuild = (id: string): { spec: WhiteboxSpec; dressed: WhiteboxSpec } => buildStage(id, stageSeed(id), RECIPES[id].look);

const caches: Map<string, unknown>[] = [];
// 换种子（每局、每张图）：房间链的图重拼
onRoomsSeed(() => { for (const c of caches) for (const id of Object.keys(RECIPES)) c.delete(id); });

/** 按图号现算现存的表（地景装点要先盖一遍地形，不在模块载入时把五张图都算掉；Object.entries 照常能遍历） */
function lazy<T>(ids: string[], make: (id: string) => T): Record<string, T> {
  const out = {} as Record<string, T>, cache = new Map<string, T>();
  caches.push(cache);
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

const ROOMS = lazy(Object.keys(RECIPES), roomsBuild);

/** 压缩过的手写白盒（compact.ts；还没装点）+ 坐标换算；`compact=0` / WB_COMPACT=0 时就是手写的原尺寸 */
const COMPACTED = lazy(Object.keys(HAND), id => compactEnabled()
  ? compactWhitebox(HAND[id], COMPACT[id])
  : { spec: HAND[id], mapper: IDENTITY_MAPPER, dropped: [] as string[] });
export const COMPACT_WHITEBOXES: Record<string, WhiteboxSpec> = lazy(Object.keys(HAND), id => COMPACTED[id].spec);
/** 这张图的坐标换算（原坐标 → 压缩后）：按原坐标写的配置（redo/maps.ts、redo/fxMaps.ts 的 1-4）用它换算；房间链的图不换 */
export const compactMapper = (id: string): CompactMapper => (id in HAND ? COMPACTED[id].mapper : IDENTITY_MAPPER);
/** 压缩时删掉的件（叠在一起的小道具），给检查脚本看 */
export const compactDropped = (id: string): string[] => (id in HAND ? COMPACTED[id].dropped : []);

/**
 * 地图编辑器（map-editor.html）用：手写白盒 → 压缩 → 地景装点（dress.ts，不叠编辑器的改动）和改动档。
 * 下面的 WHITEBOXES = 两者叠好的结果，编辑档在 edits/<图>.ts（编辑器存盘时整份重写），叠法见 edits.ts
 */
export const RAW_WHITEBOXES: Record<string, WhiteboxSpec> = lazy(Object.keys(HAND), id => dressWhitebox(COMPACTED[id].spec, mapDress(DRESS[id], COMPACTED[id].mapper)));
export const MAP_EDITS: Record<string, MapEdits> = { [WB_1_4.id]: EDITS_1_4 };

/**
 * 第一章白盒登记表（纯数据，不依赖 three）：房间链的四张图 + 首领关 1-4。检视页 desert-lab.html?map=1-1、探针 scripts/desert/whitebox-probe.mjs、
 * 测试 tests/desert-whitebox.test.mjs 都从这里取。房间链 = 配方按种子拼 → 背风沙尾；1-4 = 手写白盒（maps/）→ 压缩（compact.ts）→ 地景装点（dress.ts）→ 编辑器改动（edits/）
 */
export const WHITEBOXES: Record<string, WhiteboxSpec> = lazy([...Object.keys(RECIPES), ...Object.keys(HAND)].sort(), id => id in RECIPES
  ? ROOMS[id].dressed
  : applyEdits(RAW_WHITEBOXES[id], MAP_EDITS[id]));

export { buildTerrain, sunVector, allSites, type WbTerrain, type ResolvedBlock } from './terrain';
export { probeWhitebox, formatReport, WhiteboxProbe, type ProbeReport, type RouteReport } from './probe';
export { WB_COLORS, WB_METRICS, type WhiteboxSpec, type WbSite, type V2, type V3 } from './types';
export { WB_ASSETS, type WbAsset } from './assets';
