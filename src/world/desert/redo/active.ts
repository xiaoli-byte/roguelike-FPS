/**
 * 第一章重做版的范围（没有依赖，关卡排程 / 关卡导演都能轻量引用）：浏览器里这几张图的场景文档一律由白盒编出来
 * （1-1 / 1-2 / 1-3 / 1-A 房间链 + 首领关 1-4），不读 Unity 导出的场景清单 / 场景文件（用户 2026-11-26：「以后unity是要删除的」）。
 * 从前网址 `redo=0` / `desert=0` 回到 Unity 导出的旧大图的开关 2026-12-11 删了（不做大世界）。
 * node 里（测试、脚本）不编：关卡排程 / 导演的测试拿 public/assets/levels/ 下那几份老导出当固定的场景数据。
 */
export const REDO_STAGE_IDS: readonly string[] = ['1-1', '1-2', '1-3', '1-4', '1-A'];

export function redoEnabled(): boolean {
  return typeof location !== 'undefined';
}

/** 这张图走重做版 */
export function redoStage(id: string): boolean {
  return REDO_STAGE_IDS.includes(id) && redoEnabled();
}
