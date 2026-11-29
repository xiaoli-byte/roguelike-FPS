/**
 * 回雪环刃的回旋（网页原创；参数在 WeaponDef.projectile 的 pierceAll / returnAfter / returnSpeedMult）。
 *
 * 设计：掷出旋转环刃，穿透所有敌人（不被 pierce 词条限制），飞出 returnAfter 米、撞墙 / 落地（或飞出场外）后折返飞回玩家，
 * 回程能再次命中（去程打过的也算）；玩家接住（飞回 1.6 米内）返还 1 发弹药，并有接刃反馈（枪模轻震 + 一闪 + 清脆音）。
 * 一枚接一枚地接、不落空，就能一直掷下去——射速 1.5 发 / 秒、来回约 1.3 秒，四枚环刃正常轮得过来。
 *
 * 分工：
 *   · 弹体怎么飞在 src/combat/Projectiles.ts（文件头「回旋」一条）：去程到头刹一下再甩回来、回程每帧对准玩家、不认墙和地面
 *     （玩家绕到墙后也飞得回来，不会卡住）、飞进接住半径回调 onCatch；玩家倒下时回程的环刃直接消失；
 *   · 本模块：发射时把回调挂到弹体上（{@link GlaiveReturn.emit}）、切过敌人 / 折返 / 接住时的表现与退弹、架上的环刃在不在（给枪模）。
 *
 * 细则：
 *   · 伤害只有弹体的直击（Projectiles 用发射时的那份请求结算：source 'weapon'、带 weaponUid、procDepth 0，去程回程各算一次命中，
 *     照常吃词条 / 元素 / 暴击）；本模块不结算任何伤害，回调里只出特效、出声、退弹，所以没有重入的问题；
 *   · 退弹只认「这一发真的花了弹药」（ArsenalShot.consumed，WeaponSystem.shoot 扣没扣弹）：无限弹药期间、或传说「无尽」免耗的
 *     那一枚接住不退（没花就没得还）；武器已经不在槽里（丢了 / 换了）不退；在副槽里（切了枪）照退、只是没有枪模那一下；
 *     弹匣满了进备弹，都满了就算了；
 *   · 「还有环刃在外面」（{@link GlaiveReturn.airborne}）：每掷一枚记一条、接住销一条，没接住的到时自己作废（弹体被回收时没有回调，
 *     所以按最长的来回时间算，不靠计数配平）。WeaponSystem 靠它在弹匣打空时先等环刃回来、不自动换弹——射速堆高到四枚全在外面时，
 *     不会被一次 1.8 秒的整匣换弹锁住；已经在换的那一次（打空后起的）接回环刃当场中断（WeaponSystem.refund）；
 *   · 已经掷出去的环刃不跟着手上的枪走：切枪、换弹都不影响它飞回来；暂停时弹体不动、这里也不走；
 *     换关由 ProjectileSystem.clear 回收飞着的环刃（不回调、不退弹），这里的 clear() 只复位计时；
 *   · 连着接：上一次接住后 CatchStreakWindow 秒内又接住一枚，接刃音一枚比一枚高（最多升 CatchStreakMax 级）。
 * 约束与写法见 ./shared.ts 文件头；特效入口 fxExtras(ctx)?.glaiveThrow / glaiveHit / glaiveTurn / glaiveCatch（实现在 src/fx/guns/GlaiveFx.ts），
 * 飞行中的刃风残影 glaiveWake 由 Projectiles 按路程调；弹体造型在 src/combat/ProjectileVisuals.ts 的 'glaive'。
 * 音效不新增 SfxId：出手 = 定义里的 shot_bow（弦响，音高 ×0.8）+ 这里叠的 blade_swing（破风）；切过敌人 blade_hit 提高音高（轻、脆）；
 * 折返一声更高的 blade_swing，撞墙折返再叠一声高音 blade_hit 当「当」；接住 = reload_end 提高音高（咔 + 一声清脆的「叮」）。
 */
import * as THREE from 'three';
import type { Element, GameContext } from '../../core/types';
import { ELEMENT_COLORS } from '../../core/types';
import { fxExtras } from '../../fx/extras';
import type { WeaponDef } from '../WeaponDefs';
import type { ArsenalHost, ArsenalShot } from './shared';

export const GLAIVE = {
  /** 接住一枚返还几发 */
  Refund: 1,
  /** 掷出后架上空着的秒数（下一枚环刃转上来之前；弹匣打空时一直空着） */
  RackDelay: 0.22,
  /** 接住时的枪模轻震：向后（米）、枪口上抬（弧度） */
  CatchKickBack: 0.012,
  CatchKickRot: 0.03,
  /** 无元素时环刃的冷白（定义里没写 projectile.color 时的兜底） */
  Steel: 0xe8f4ff,
  /** 出手叠在弦响上的破风声（blade_swing） */
  ThrowVolume: 0.5,
  ThrowPitch: 1.25,
  /** 切过敌人的一声（blade_hit 提高音高；带位置，远处的轻） */
  HitVolume: 0.3,
  HitPitch: 1.35,
  /** 折返的破风（比出手高）；撞墙折返再叠的一声「当」（blade_hit 更高） */
  TurnVolume: 0.45,
  TurnPitch: 1.7,
  ClangVolume: 0.42,
  ClangPitch: 1.9,
  /** 接住的清脆音（reload_end 提高音高）；连着接每枚再 × CatchPitchStep，最多升 CatchStreakMax 级；不在手上（副槽）时音量 × CatchAwayVolume */
  CatchVolume: 0.6,
  CatchPitch: 1.6,
  CatchPitchStep: 1.07,
  CatchStreakMax: 5,
  CatchStreakWindow: 1.6,
  CatchAwayVolume: 0.55,
  /** 回程最多飞几秒（同 combat/Projectiles.ts 的 RETURN_LIFE，改一边要改另一边）；去程按「路程 ÷ 弹速」再放宽这么多倍（末段刹车） */
  ReturnLife: 3,
  OutSlack: 1.5,
} as const;

/** 这把枪的弹体会飞回来（单发、projectile.returnAfter > 0） */
export function glaiveHandles(def: WeaponDef | null | undefined): boolean {
  return !!def && !!def.projectile && def.projectile.returnAfter > 0 && def.projectile.count <= 1;
}

/** 架上的环刃不在：弹匣打空，或刚掷出、下一枚还没转上来 */
export function rackEmpty(mag: number, sinceThrow: number): boolean {
  return !(mag > 0) || sinceThrow < GLAIVE.RackDelay;
}

/** 环刃 / 刃风的颜色：有元素用元素色，物理用定义里的弹体色（冷白） */
export function glaiveColor(element: Element, base: number | undefined): number {
  return element === 'none' ? base ?? GLAIVE.Steel : ELEMENT_COLORS[element];
}

/** 连着接的枚数：上一次接住到现在不超过 CatchStreakWindow 秒就接着数，否则从 1 重新数 */
export function nextCatchStreak(streak: number, sinceCatch: number): number {
  return sinceCatch <= GLAIVE.CatchStreakWindow ? Math.max(0, Math.floor(streak)) + 1 : 1;
}

/** 第 streak 枚（1 起）接刃音的音高倍率：一枚比一枚高，升到 CatchStreakMax 级为止 */
export function catchPitch(streak: number): number {
  const steps = Math.min(GLAIVE.CatchStreakMax, Math.max(0, Math.floor(streak) - 1));
  return GLAIVE.CatchPitch * Math.pow(GLAIVE.CatchPitchStep, steps);
}

/**
 * 一枚环刃从掷出到飞回手里大约要多久（秒；不算去程末段的刹车和回程起步的加速，约少算 0.1 秒）：
 * 去程 returnAfter 米按弹速飞，回程按 弹速 × returnSpeedMult 飞。撞墙提前折返只会更短。
 */
export function glaiveRoundTrip(p: { speed: number; returnAfter: number; returnSpeedMult: number }): number {
  if (!(p.speed > 0) || !(p.returnAfter > 0)) return 0;
  return p.returnAfter / p.speed + p.returnAfter / (p.speed * Math.max(0.1, p.returnSpeedMult));
}

/**
 * 一枚环刃掷出后最久多少秒一定不在外面了（接住了，或回程超时被回收）：去程（放宽 OutSlack 倍）+ 回程的寿命上限。
 * 「还有环刃在外面」的记录按它作废
 */
export function glaiveOutLife(p: { speed: number; returnAfter: number }): number {
  const out = p.speed > 0 && p.returnAfter > 0 ? (p.returnAfter / p.speed) * GLAIVE.OutSlack : 0;
  return out + GLAIVE.ReturnLife;
}

const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** 一枚在外面的环刃：哪把枪掷的、还有多久作废（left ≤ 0 = 空槽） */
interface Flight {
  uid: number;
  left: number;
}

export class GlaiveReturn {
  /** 在外面的环刃（槽只增不减、按 left 复用；正常同时只有两三枚） */
  private readonly flights: Flight[] = [];
  /** 距上次掷出 / 上次接住的秒数（没有过为 99；枪模读） */
  sinceThrow = 99;
  sinceCatch = 99;
  /** 累计掷出 / 接住 / 退回弹药的次数（调试 / 测试读） */
  throws = 0;
  catches = 0;
  refunded = 0;
  /** 连着接住了几枚（接刃音逐枚升调） */
  streak = 0;

  constructor(
    private readonly ctx: GameContext,
    private readonly host: ArsenalHost,
  ) {}

  /**
   * 一发：照普通投射物掷出（穿透全部 / 折返参数由 Firing 从定义透传），切过敌人 / 折返 / 接住的回调挂在弹体上。
   * 回调各自带着这一枚自己的东西（哪把枪掷的、颜色、出手方向、花没花弹药），和之后手上换成什么无关。
   */
  emit(shot: ArsenalShot): void {
    const ctx = this.ctx;
    const uid = shot.inst.uid;
    const color = glaiveColor(shot.element, shot.R.def.projectile?.color);
    // 这一发有没有真的花掉弹药：无限弹药期间、传说「无尽」免耗的那一枚接住不退
    const paid = shot.consumed;
    const aim = ctx.player.getAimDirection(new THREE.Vector3());
    /** 这一枚折返了没有（切痕火花的方向：去程沿出手方向，回程朝玩家） */
    let back = false;
    this.sinceThrow = 0;
    this.throws++;
    const p = shot.R.def.projectile;
    this.launch(uid, p ? glaiveOutLife(p) : GLAIVE.ReturnLife);
    this.host.projectile(shot, {
      onImpact: (point, enemy) => {
        if (enemy) this.sliced(point, back ? null : aim, color);
      },
      onTurn: (point, wall) => {
        back = true;
        this.turned(point, aim, color, wall);
      },
      onCatch: (point) => this.caught(uid, point, color, paid),
    });
    // 出手：弦响（定义里的枪声）上叠一声破风，枪口甩出几道刃风
    ctx.audio.play('blade_swing', { volume: GLAIVE.ThrowVolume, pitch: GLAIVE.ThrowPitch * (0.95 + Math.random() * 0.1) });
    fxExtras(ctx)?.glaiveThrow?.(this.host.muzzle(_muzzle), aim, color);
  }

  /** 切过一名敌人（伤害已由弹体结算）：白色切痕火花 + 轻脆的一声。dir = 飞行方向；null = 回程，朝玩家 */
  private sliced(point: THREE.Vector3, dir: THREE.Vector3 | null, color: number): void {
    const ctx = this.ctx;
    if (dir) {
      _dir.copy(dir);
    } else {
      const pl = ctx.player;
      _dir.set(pl.position.x - point.x, pl.position.y + pl.height * 0.72 - point.y, pl.position.z - point.z);
      if (_dir.lengthSq() > 1e-8) _dir.normalize();
      else _dir.set(0, 0, 1);
    }
    fxExtras(ctx)?.glaiveHit?.(point, _dir, color);
    ctx.audio.play('blade_hit', { position: point, volume: GLAIVE.HitVolume, pitch: GLAIVE.HitPitch * (0.94 + Math.random() * 0.12) });
  }

  /** 折返那一刻（wall = 撞墙 / 落地折返）：折返点的薄环 + 一声更高的破风；撞墙再叠一声「当」 */
  private turned(point: THREE.Vector3, aim: THREE.Vector3, color: number, wall: boolean): void {
    const ctx = this.ctx;
    fxExtras(ctx)?.glaiveTurn?.(point, aim, color, wall);
    ctx.audio.play('blade_swing', { position: point, volume: GLAIVE.TurnVolume, pitch: GLAIVE.TurnPitch });
    if (wall) ctx.audio.play('blade_hit', { position: point, volume: GLAIVE.ClangVolume, pitch: GLAIVE.ClangPitch });
  }

  /**
   * 回程被玩家接住：返还弹药（这一发花过弹药、武器还在槽里才退；弹匣满了进备弹），接刃反馈——
   * 拿在手上：枪模轻震、架上一闪、清脆音；在副槽里：只有轻一点的清脆音；武器已经不在了：只在接住的位置闪一下。
   */
  private caught(uid: number, point: THREE.Vector3, color: number, paid: boolean): void {
    const ctx = this.ctx;
    const host = this.host;
    this.catches++;
    this.streak = nextCatchStreak(this.streak, this.sinceCatch);
    this.sinceCatch = 0;
    this.land(uid);
    const inst = host.held(uid);
    const inHand = !!inst && host.active() === inst;
    if (inst && paid) this.refunded += host.refund(inst, GLAIVE.Refund);
    if (inHand) host.kick(GLAIVE.CatchKickBack, GLAIVE.CatchKickRot);
    fxExtras(ctx)?.glaiveCatch?.(inHand ? host.muzzle(_muzzle) : point, color);
    if (inst) ctx.audio.play('reload_end', { volume: GLAIVE.CatchVolume * (inHand ? 1 : GLAIVE.CatchAwayVolume), pitch: catchPitch(this.streak) });
  }

  /** 这把枪（按 uid）还有几枚环刃在外面（掷出去了、还没接住也还没作废） */
  airborne(uid: number): number {
    let n = 0;
    for (const f of this.flights) if (f.left > 0 && f.uid === uid) n++;
    return n;
  }

  /** 记一枚掷出去的环刃（life 秒后自己作废） */
  private launch(uid: number, life: number): void {
    let slot: Flight | null = null;
    for (const f of this.flights) {
      if (f.left <= 0) {
        slot = f;
        break;
      }
    }
    if (!slot) {
      slot = { uid: 0, left: 0 };
      this.flights.push(slot);
    }
    slot.uid = uid;
    slot.left = Math.max(0.001, life);
  }

  /** 接住一枚：销掉这把枪最早掷出去的那一条（剩余时间最短的） */
  private land(uid: number): void {
    let oldest: Flight | null = null;
    for (const f of this.flights) if (f.left > 0 && f.uid === uid && (!oldest || f.left < oldest.left)) oldest = f;
    if (oldest) oldest.left = 0;
  }

  /** 每帧（WeaponSystem 的三个出口都会调）；dt ≤ 0（暂停）不走 */
  update(dt: number): void {
    if (!(dt > 0)) return;
    if (this.sinceThrow < 99) this.sinceThrow = Math.min(99, this.sinceThrow + dt);
    if (this.sinceCatch < 99) this.sinceCatch = Math.min(99, this.sinceCatch + dt);
    for (const f of this.flights) if (f.left > 0) f.left = Math.max(0, f.left - dt);
  }

  /** 换关 / 回菜单：飞在外面的环刃由 ProjectileSystem.clear 回收（不回调），这里复位计时、连接计数与「在外面」的记录 */
  clear(): void {
    this.sinceThrow = 99;
    this.sinceCatch = 99;
    this.streak = 0;
    for (const f of this.flights) f.left = 0;
  }
}
