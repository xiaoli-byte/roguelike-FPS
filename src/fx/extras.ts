/**
 * 技能用的分层特效入口（docs/art/fx-style.md 第五节）。这些不在 IFx 里（IFx 是全游戏的契约，这里只是火系技能先用上的几样），
 * 用 fxExtras(ctx) 取；特效系统换成别的实现（测试桩）时返回 null，调用方用 ?. 跳过即可。
 */
import type * as THREE from 'three';
import type { GameContext } from '../core/types';
import type { SealHandle, SealOptions } from './Seal';

export type { SealHandle, SealOptions } from './Seal';

export interface IFxExtras {
  /** 画一枚法印：从外圈往里逐圈写出 → 停留 → 淡出 */
  seal(center: THREE.Vector3, normal: THREE.Vector3 | null, radius: number, color: number, opts?: SealOptions): SealHandle;
  /** 蓄力：四周一圈光点盘旋着向 target（+ offY）收拢 */
  gather(center: THREE.Vector3, color: number, count: number, radius: number, target: THREE.Vector3, offY?: number): void;
  /** 出手：沿 dir 的一束拉丝火星 + 一闪 */
  castSparks(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 飞行物身后落下的一条火舌 */
  flameShed(pos: THREE.Vector3, vel: THREE.Vector3, color: number, size?: number): void;
  /** 火系命中：一闪 → 火舌窜起 + 火星 → 余烬 */
  flameHit(pos: THREE.Vector3, color: number, scale?: number): void;
  /** 火系技能落点：甩出去的火舌、会蹦的炭火，慢半拍的符点和烟 */
  flameBurst(pos: THREE.Vector3, color: number, scale?: number): void;
  /** 砸地（土系）：碎石往外崩、贴地火星，慢半拍沿半径一圈尘团和几枚符点 */
  earthBurst(center: THREE.Vector3, color: number, radius: number): void;
  /** 落雷点 / 雷系出手：电弧贴地爬两拍、光屑迸开、一盏短灯 */
  arcBurst(center: THREE.Vector3, color: number, scale?: number): void;
  /** 一道拉长的光痕（冲刺风痕、二段跳火星）：沿速度拉长，不受重力 */
  streak?(pos: THREE.Vector3, vel: THREE.Vector3, color: number, life: number, width?: number): void;
  /** 一团扬尘（冲刺 / 落地） */
  dust?(pos: THREE.Vector3, vel: THREE.Vector3, color: number, size: number, life: number): void;
  /** 喷火器的一颗火舌（smoke = 烟） */
  flameJet?(pos: THREE.Vector3, vel: THREE.Vector3, color: number, size: number, life: number, smoke?: boolean): void;

  // ───── 网页原创枪的专属特效：实现在 src/fx/guns/<枪>Fx.ts（约定见 src/fx/guns/kit.ts），FxSystem 只做转发 ─────
  // 全是可选方法：调用一律写 fxExtras(ctx)?.xxx?.(...)，测试桩里没有就自动跳过。每把枪一组，要加新入口加在自己那一组里

  // 连珠雷铳（src/fx/guns/ArcChainFx.ts）
  /** 枪口的分叉电火：pos = 枪口（主场景世界坐标），dir = 射击方向（单位向量） */
  chainMuzzle?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 一跳电弧 from → to + 跳点的电火花（hop 从 1 起：第几跳） */
  chainHop?(from: THREE.Vector3, to: THREE.Vector3, color: number, hop: number): void;
  /** 最后一跳的收尾电环 */
  chainEnd?(pos: THREE.Vector3, color: number): void;

  // 回雪环刃（src/fx/guns/GlaiveFx.ts）
  /** 出手：枪口甩出的几道刃风（pos = 枪口，dir = 出手方向） */
  baihuRoar?(center: THREE.Vector3, radius: number, color: number): void;
  glaiveThrow?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 飞行中的刃风残影：pos = 环刃中心，vel = 速度（米 / 秒），radius = 环刃半径（米，缺省 0.34） */
  glaiveWake?(pos: THREE.Vector3, vel: THREE.Vector3, color: number, radius?: number): void;
  /** 命中敌人的白色切痕火花：dir = 环刃飞行方向 */
  glaiveHit?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 折返点的薄环：dir = 折返前的飞行方向，wall = 撞墙折返 */
  glaiveTurn?(pos: THREE.Vector3, dir: THREE.Vector3, color: number, wall: boolean): void;
  /** 接住飞回的环刃的一闪 */
  glaiveCatch?(pos: THREE.Vector3, color: number): void;
}

export function fxExtras(ctx: GameContext): IFxExtras | null {
  const fx = ctx.fx as unknown as Partial<IFxExtras>;
  return typeof fx.seal === 'function' && typeof fx.flameBurst === 'function' ? (fx as IFxExtras) : null;
}
