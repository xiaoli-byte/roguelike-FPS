import type { UnitySceneDocument } from '../UnityLevelLibrary';
import type { DesertMapArt } from './spec';
import { REDO_STAGE_IDS, redoEnabled, redoStage } from './redo/active';
import { onRoomsSeed, setRoomsSeed } from './rooms/active';

/**
 * 第一章美术层（docs/art/level-art.md）。2026-11-25 起整章重做：版面按 src/world/desert/whitebox/ 的白盒编成场景文档（redo/），
 * 玩法数据读 redo/play.ts（从 Unity 导出一次性搬来；用户 2026-11-26：「以后unity是要删除的」——重做版不读 unity-levels 的任何东西）。
 * 1-1 / 1-2 / 1-3 / 1-A 是房间链（rooms/），首领关 1-4 是手写白盒；旧大图（Unity 导出的、手写的）和切回它们的 `redo=0` / `rooms=0` 开关 2026-12-11 删了。
 * 挂点：StageDirector 取文档（desertDocument）并改文档（prepareDesertArt + patchDesertDocument），UnityEnvironmentView 读空气 / 云天 / 光柱覆写，
 * MechanismSystem 取 / 改机关数据，UnitySceneView 建运行时层（DesertArtLayer），氛围摆位读 layout。
 */
const redoCache = new Map<string, DesertMapArt | null>();
let redoModule: typeof import('./redo/runtime') | null = null;
// 房间链换种子：白盒重拼了，按旧白盒建的规格（太阳、风、版面）跟着作废
onRoomsSeed(() => redoCache.clear());

export { redoEnabled };

/** 这张图的规格；没有返回 null */
export function desertArt(id: string): DesertMapArt | null {
  if (!REDO_STAGE_IDS.includes(id) || !redoEnabled() || !redoModule) return null;
  if (!redoCache.has(id)) redoCache.set(id, redoModule.redoArt(id));
  return redoCache.get(id) ?? null;
}

/** 改文档之前要异步备好的东西：重做版先编译白盒、建新做的件 */
export async function prepareDesertArt(id: string): Promise<void> {
  if (!redoStage(id)) return;
  redoModule ??= await import('./redo/runtime');
  await redoModule.prepareRedo(id);
}

/**
 * 重做版的整份场景文档（已改好、带新件的碰撞）；这张图不走重做版返回 null（照旧读 Unity 导出的）。
 * seed = 这一局的种子：房间链按它拼这一关（每局、每张图不一样；网址 roomseed 钉死时不看它）
 */
export function desertDocument(id: string, seed?: number): Promise<UnitySceneDocument> | null {
  if (!redoStage(id)) return null;
  if (seed !== undefined && Number.isFinite(seed)) setRoomsSeed(seed);
  return prepareDesertArt(id).then(() => redoModule!.redoDocument(id));
}

export { patchDesertDocument, patchDesertMechanisms, isDesertPatched } from './document';
export { DesertArtLayer } from './layer';
export type { DesertMapArt, DesertPart, DesertBuild, DesertLight, DesertLayoutTuning } from './spec';
