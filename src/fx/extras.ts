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
  glaiveThrow?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 飞行中的刃风残影：pos = 环刃中心，vel = 速度（米 / 秒），radius = 环刃半径（米，缺省 0.34） */
  glaiveWake?(pos: THREE.Vector3, vel: THREE.Vector3, color: number, radius?: number): void;
  /** 命中敌人的白色切痕火花：dir = 环刃飞行方向 */
  glaiveHit?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 折返点的薄环：dir = 折返前的飞行方向，wall = 撞墙折返 */
  glaiveTurn?(pos: THREE.Vector3, dir: THREE.Vector3, color: number, wall: boolean): void;
  /** 接住飞回的环刃的一闪 */
  glaiveCatch?(pos: THREE.Vector3, color: number): void;

  // 爆竹钉铳（src/fx/guns/FirecrackerFx.ts）
  /** 出膛：枪口迸出的几颗金火星（pos = 枪口，dir = 射击方向） */
  crackerShot?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 钉住的那一下：钉入点溅几颗火星（out = 钉尾朝向，单位向量） */
  crackerStick?(pos: THREE.Vector3, out: THREE.Vector3, color: number): void;
  /**
   * 挂着的那枚爆竹钉（池化网格）：玩法侧每帧调一次才留在场上，不调就自己收掉。pos = 钉入点，out = 钉尾朝向（单位向量），
   * urgency 0..1（引线头越闪越快），id = 玩法侧的槽号（同一枚一直用同一个）
   */
  crackerNail?(pos: THREE.Vector3, out: THREE.Vector3, color: number, urgency: number, id: number): void;
  /** 引线嘶嘶冒的火星：pos = 钉尾，urgency 0..1，越接近爆炸越大（火星越多越亮） */
  crackerFuse?(pos: THREE.Vector3, color: number, urgency: number): void;
  /**
   * 炸开：一闪 + 红纸屑 + 金色火星 + 一小口硝烟（玩法侧的 combat.explode 带 noFx，爆炸的样子全在这儿）。
   * radius = 爆炸半径（米），chained = 连环爆里的一枚，id = 挂着的那枚网格的槽号（顺手收掉；缺省不收）
   */
  crackerPop?(pos: THREE.Vector3, color: number, radius: number, chained: boolean, id?: number): void;

  // 逐日机铳（src/fx/guns/SunchaserFx.ts）
  /** 散热片冒的热浪火星：pos = 枪口，dir = 射击方向，heat 0..1。玩法侧热着的时候每帧调，这里按热度限流（越热越密） */
  sunHeat?(pos: THREE.Vector3, dir: THREE.Vector3, heat: number): void;
  /** 过载时枪口的放射状日芒（过载期间每发调一次）；ignite = 刚进过载的那一下（更大的一圈 + 一闪） */
  sunOverdrive?(pos: THREE.Vector3, dir: THREE.Vector3, color: number, ignite?: boolean): void;
  /** 过载那一发打中敌人迸的金星：pos = 落点，dir = 弹道方向 */
  sunHit?(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void;
  /** 停火回落、散热片合上喷的一口蒸汽：heat = 回落前的热度 */
  sunVent?(pos: THREE.Vector3, dir: THREE.Vector3, heat: number): void;
}

export function fxExtras(ctx: GameContext): IFxExtras | null {
  const fx = ctx.fx as unknown as Partial<IFxExtras>;
  return typeof fx.seal === 'function' && typeof fx.flameBurst === 'function' ? (fx as IFxExtras) : null;
}
