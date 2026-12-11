import type { CompactConfig } from './compact';

/**
 * 手写白盒的压缩配置（compact.ts；坐标是手写白盒的原坐标）。没写的图 = 不压。现在只剩首领关 1-4：
 * 1-1 / 1-2 / 1-A 的手写大图（和不压的 1-3）2026-12-11 删了，这几张图改成房间链（rooms/），本来就是这个体量。
 * 目标（对标《枪火重生》一关的体量，2026-12-01 用户：「大而空…场景是为内容服务的」）：主线 280–360 m，据点场地半径 16–20 m，
 * 两场仗之间 15–35 m。zones 圈住算好净宽、不能压的组合（圈里原尺寸或少压一点）。
 */
export const COMPACT: Record<string, CompactConfig> = {
  // 1-4 首领场：320 × 300 → 272 × 255 m，绕泉环线 255 → 220 m。沙山的高度跟着缩（坡度不变——内坡本来就卡在走不上去的角度上）；
  // 月泉阁、长廊、门楼、庭院是按净宽和高差算好的一整套（环线要从敞厅柱间穿过去，木梯要接上二层台）：整圈原样搬，圈里高度不缩
  '1-4': {
    k: 0.85, kv: 0.85,
    zones: [{ at: [176, 170], r: 38, scale: 1, kv: 1 }],
  },
};

/** 压缩开关：默认开。网页加 `compact=0`、node 里设环境变量 WB_COMPACT=0 = 用手写白盒的原尺寸（对比用） */
export function compactEnabled(): boolean {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('compact') === '0') return false;
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.WB_COMPACT !== '0';
}
