/**
 * 网页原创枪（连珠雷铳 / 回雪环刃 / 爆竹钉铳 / 逐日机铳）机制模块共用的类型。只有类型，没有运行时代码。
 *
 * 结构（WeaponSystem 只认识 {@link ./Arsenal.Arsenal} 这一个类，测试给它打一个桩就够）：
 *   WeaponSystem ──（ArsenalHost：弹道 / 枪口 / 退弹 / 枪模轻震）──▶ Arsenal ──▶ ArcChain / GlaiveReturn / Firecracker / SunRamp
 * 每把枪的机制只写在自己的模块里：导出判定函数 xxxHandles(def)、常量对象、纯函数，和一个类（emit / update / stop / clear）。
 *
 * 写机制模块时的硬约束（都有测试卡着）：
 *   · 能在 node 里无 DOM 地顶层加载：顶层不碰 document / window / canvas / 贴图 / 着色器；运行时 import 只用 'three'、'../../core/types'、
 *     '../../core/math'、'../../fx/extras' 和本目录的文件，其余一律 import type（WeaponDefs / WeaponStats / Firing / Viewmodel 都只取类型）；
 *   · 不 new PointLight / 材质 / 几何体；需要每帧推进的东西自己建对象池 + 定时队列（update 里走），clear() 清空；
 *   · 特效走 fxExtras(ctx)?.xxx?.()（src/fx/extras.ts 的可选方法，实现在 src/fx/guns/），通用的走 ctx.fx.*；
 *   · 伤害请求：base 不乘玩家 damagePct（Combat 会乘）；source 固定 'weapon'、带 weaponUid；point / direction 传副本（Combat 会存）；
 *     衍生伤害（连跳、引线爆炸）设 procDepth ≥ 1，免得词条效果再连锁；连跳另带 tags: ['chain']；
 *   · 结算里的回调可能同步又开一枪（重入）：遍历共享数组时照 FlameCone 的 burning 标志做保护。
 */
import type * as THREE from 'three';
import type { DamageRequest, DamageResult, Element, IEnemy, ProjectileSpec, WeaponInstance } from '../../core/types';
import type { ShotMods } from '../Firing';
import type { ResolvedWeapon } from '../WeaponStats';

/** 一发：WeaponSystem.shoot 已经扣过弹、掷过传说特性、定好元素与倍率，交给机制模块去「打出去」 */
export interface ArsenalShot {
  inst: WeaponInstance;
  R: ResolvedWeapon;
  /** 本发元素（随机元素 / 元素轮转） */
  element: Element;
  /** 整体散布（半角弧度） */
  spread: number;
  /** 伤害倍率（传说「终焉」等，已由调用者合并） */
  mult: number;
  forceCrit: boolean;
  /**
   * 这一发有没有真的扣掉弹药：无限弹药期间、或传说「无尽」免耗的那一发为 false。
   * 「把弹药还回去」的机制（回雪环刃接住返还）只认它，免得没扣的那一发也退、弹药凭空多出来
   */
  consumed: boolean;
}

/** 命中扫描每打中一名敌人的回调：伤害已经结算；req.point / req.direction 是这次命中的落点与方向（副本），res = null 表示没结算 */
export type HitscanHit = (enemy: IEnemy, req: DamageRequest, res: DamageResult | null) => void;

/** WeaponSystem 提供给机制模块的那几样（构造 Arsenal 时传入） */
export interface ArsenalHost {
  /** 枪口的主场景世界坐标（曳光 / 枪口特效的起点），写入 out 并返回 */
  muzzle(out: THREE.Vector3): THREE.Vector3;
  /** 本局随机数（要进存档 / 可复现的掷骰用它；纯视觉抖动用 Math.random） */
  rand(): number;
  /**
   * 照普通命中扫描打这一发（Ballistics.hitscan：散布、穿透、距离衰减、曳光、墙面落点都照常）。
   * mods = 额外的伤害倍率 / 穿透 / 反馈强度（缺省无）；onHit = 每命中一名敌人回调一次；tracerScale = 曳光宽度倍率（缺省 1）
   */
  hitscan(shot: ArsenalShot, mods?: ShotMods | null, onHit?: HitscanHit | null, tracerScale?: number): void;
  /** 照普通投射物发这一发（Ballistics.projectile）；extra 并进 ProjectileSpec（onTurn / onCatch / onStick 等回调从这里挂） */
  projectile(shot: ArsenalShot, extra?: Partial<ProjectileSpec> | null): void;
  /** 实例当前的实际数值（稀有度 / 强化 / 词条 / 玩家属性） */
  resolve(inst: WeaponInstance): ResolvedWeapon;
  /** 还在武器槽里的那把（按 uid）；已经丢掉 / 换掉的返回 null */
  held(uid: number): WeaponInstance | null;
  /** 当前手上的武器 */
  active(): WeaponInstance | null;
  /** 退回弹药：先补弹匣（不超过容量），补不下的进备弹（不超过上限）；武器已不在槽里时不退。返回实际退了几发 */
  refund(inst: WeaponInstance, rounds: number): number;
  /** 第一人称枪模轻震一下（back 米、rot 弧度；接住环刃之类的手感反馈） */
  kick(back: number, rot: number): void;
}

/** 每帧的武器状态：当前手上是普通枪（不是碎刃、不是空手）时才有 */
export interface ArsenalFrame {
  inst: WeaponInstance;
  R: ResolvedWeapon;
  /** 这一帧扳机按着、而且能开火（没在切枪 / 换弹 / 冲刺，弹匣里有弹） */
  firing: boolean;
  reloading: boolean;
  /** 距上一发的秒数（没开过为很大的数） */
  sinceShot: number;
}
