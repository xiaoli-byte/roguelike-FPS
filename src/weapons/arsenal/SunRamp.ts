/**
 * 逐日机铳的升温与过载（网页原创；参数在 WeaponDef.ramp）。
 *
 * 设计：按住越打越快——持续开火 ramp.time 秒热度 0 → 1，射速倍率 1 → ramp.maxRate；热度满进入「过载」：每发穿透 + overdrive.pierce、
 * 伤害 × overdrive.damageMult、曳光 × overdrive.tracerMult 更粗更亮；停火 coolDelay 秒后按 coolRate 快速回落；换弹不清热度，只按
 * reloadCoolRate 慢慢掉（一匣打到过载、换完弹还剩三成多的底火；换完之后再给 coolDelay 秒才开始快速回落）。
 * 切枪 / 死亡 / 换关清零（{@link SunRamp.stop}）。
 *
 * 接线（都已接好，见 ./Arsenal.ts 与 WeaponSystem）：
 *   · 射速：WeaponSystem.autoFire 的间隔 = 1 / (rate × Arsenal.rateMult)；
 *   · 每发：{@link SunRamp.emit} 照普通命中扫描打，过载时带上额外穿透 / 伤害倍率 / 粗曳光；
 *   · HUD：热度经 IWeaponSystem.chargeProgress 给准星蓄力环与武器栏计量条（标签「热度」，满了转金）；
 *   · 枪模：ViewmodelState.heat / overdrive（WeaponModels.buildSunchaser 的 anim 读）；枪声音高随热度升（{@link SunRamp.pitchMult}）。
 *
 * 细则：
 *   · 「在开火」= 这一帧扳机按着而且打得出去（WeaponSystem 给的 ArsenalFrame.firing：没在切枪 / 换弹 / 冲刺、弹匣里有弹或无限弹药）。
 *     冲刺那一下、弹匣打空还没开始换弹的那一下都不算开火，但只要没超过 coolDelay 就不掉热度；无限弹药期间不换弹，过载能一直撑着；
 *   · 伤害只有主弹（Ballistics.hitscan 用 WeaponSystem 定好的那份请求结算：source 'weapon'、带 weaponUid、procDepth 0，照常吃词条 / 元素 / 暴击；
 *     过载多出来的穿透走同一发的穿透衰减）。本模块不另外结算任何伤害：命中回调里只出特效，敌人中途倒下、打在免疫上都不用管；
 *   · 结算里万一同步又开了一枪（重入）：过载那一发的修饰对象是复用的，重入时换一份新的，不踩外层正在用的；
 *   · 暂停 / 弹窗期间 update 不跑（dt = 0 也当没来过），热度原样留着；手上换成别的（frame = null）时照 AwayCoolRate 掉、不出特效——
 *     正常切枪会先走 stop() 清零，这只是兜底；
 *   · 表现（都只在手上是这把枪时出）：进过载的那一下——散热片弹开的「咔」+ 一口火（skill_fire 提高音高）+ 枪模轻震 + 一圈大日芒；
 *     过载中每发——枪口一圈日芒、枪声上叠一声脆响、打中敌人迸金星；从热的状态开始回落的那一下——散热片合上的「咔嗒」+ 喷汽的「嘶」；
 *     热度够高时散热片一直冒火星（开火不开火都冒，直到凉下来）。
 * 约束与写法见 ./shared.ts 文件头；特效入口 fxExtras(ctx)?.sunHeat / sunOverdrive / sunHit / sunVent（实现在 src/fx/guns/SunchaserFx.ts）。
 * 音效不新增 SfxId：枪声 = 定义里的 shot_heavy（音高 ×1.12，再随热度升到 ×1.22）；过载每发叠 shot_smg 提高音高的一声脆响；
 * 进过载 = skill_fire（呼的一口火）+ reload_end（咔）都提高音高；回落 = dash 提高音高（嘶）+ dry_fire 压低（咔嗒）。
 */
import * as THREE from 'three';
import type { DamageRequest, DamageResult, Element, GameContext, IEnemy } from '../../core/types';
import { ELEMENT_COLORS } from '../../core/types';
import { fxExtras } from '../../fx/extras';
import type { ShotMods } from '../Firing';
import type { RampParams, WeaponDef } from '../WeaponDefs';
import type { ArsenalFrame, ArsenalHost, ArsenalShot, HitscanHit } from './shared';

export const SUN_RAMP = {
  /** 满热时枪声的音高倍率（冷枪 1，中间线性） */
  HotPitch: 1.22,
  /** 过载时每发的反馈强度（后坐 / 屏震 / 落点大小的倍率；曳光另由 overdrive.tracerMult 加粗） */
  OverdriveStrength: 1,
  /** 物理（无元素）时日芒 / 金星的颜色：亮金。带元素时用元素色 */
  Gold: 0xffc23a,
  /** 开火把热度烧到这么高之后，再开始回落时才喷汽（低于它只是微温，不值得喷） */
  VentHeat: 0.45,
  /** 两口汽至少隔这么久（秒）：半热着点射不会每点一下喷一口 */
  VentGap: 0.8,
  /** 手上不是这把枪时的回落速度（热度 / 秒；兜底，正常切枪已经清零） */
  AwayCoolRate: 2.5,
  /** 热度到这儿散热片开始冒火星（fx 的 sunHeat 自己再按热度限流） */
  EmberHeat: 0.3,
  /** 进过载那一下：枪模轻震（向后米 / 枪口上抬弧度）、屏震 */
  IgniteKickBack: 0.008,
  IgniteKickRot: 0.022,
  IgniteShake: 0.09,
  IgniteShakeTime: 0.12,
  /** 进过载的一口火（skill_fire 提高音高，短成「呼」的一声）与散热片弹开的「咔」（reload_end 提高音高） */
  IgniteVolume: 0.36,
  IgnitePitch: 1.55,
  SnapVolume: 0.42,
  SnapPitch: 1.9,
  /** 过载中每发叠在枪声上的脆响（shot_smg 提高音高） */
  CrackVolume: 0.17,
  CrackPitch: 1.55,
  /** 回落喷汽的「嘶」（dash 提高音高；音量再乘喷汽强度）与散热片合上的「咔嗒」（dry_fire 压低） */
  HissVolume: 0.34,
  HissPitch: 1.7,
  ClackVolume: 0.45,
  ClackPitch: 0.72,
} as const;

/** 这把枪按住会升温（全自动命中扫描 + 有 ramp 参数） */
export function sunRampHandles(def: WeaponDef | null | undefined): boolean {
  return !!def && !!def.ramp && !def.projectile && def.mode === 'auto';
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 热度 heat（0..1）下的射速倍率：1 → maxRate 线性 */
export function rampRateMult(ramp: RampParams, heat: number): number {
  return 1 + (ramp.maxRate - 1) * clamp01(heat);
}

/**
 * 推进一步热度（纯函数）：按住开火 → 每秒 + 1 / time；换弹中 → 每秒 − reloadCoolRate；
 * 其余（松手 / 打不了）→ 停火满 coolDelay 秒后每秒 − coolRate。返回新的热度（0..1）
 */
export function rampStep(ramp: RampParams, heat: number, dt: number, firing: boolean, sinceShot: number, reloading: boolean): number {
  if (!(dt > 0)) return clamp01(heat);
  if (firing) return clamp01(heat + dt / Math.max(0.05, ramp.time));
  if (reloading) return clamp01(heat - dt * ramp.reloadCoolRate);
  if (sinceShot >= ramp.coolDelay) return clamp01(heat - dt * ramp.coolRate);
  return clamp01(heat);
}

/**
 * 从冷枪按住到进过载大约打出多少发（射速随热度线性涨，所以是平均射速 × 升温时间）：fireRate × time × (1 + maxRate) / 2。
 * 定义里是 7 × 2.2 × 1.45 ≈ 22 发——70 发的弹匣有三分之二打在过载里
 */
export function rampShotsToFull(ramp: RampParams, fireRate: number): number {
  if (!(fireRate > 0) || !(ramp.time > 0)) return 0;
  return fireRate * ramp.time * (1 + ramp.maxRate) / 2;
}

/** 过载的日芒 / 命中金星的颜色：物理用亮金，带元素用元素色 */
export function sunColor(element: Element): number {
  return element === 'none' ? SUN_RAMP.Gold : ELEMENT_COLORS[element];
}

/** 回落喷汽的强度 0..1：刚够格（VentHeat）喷一小口，过载掉下来喷满；不够格 / 非法值为 0 */
export function ventPower(peak: number): number {
  if (!(peak >= SUN_RAMP.VentHeat)) return 0;
  return 0.4 + 0.6 * clamp01((peak - SUN_RAMP.VentHeat) / (1 - SUN_RAMP.VentHeat));
}

const _muzzle = new THREE.Vector3();
const _aim = new THREE.Vector3();

export class SunRamp {
  /** 热度 0..1（1 = 过载） */
  heat = 0;
  /** 这一帧扳机按着而且打得出去（最近一次 update 的结果；枪模的持续开火脉动读） */
  firing = false;
  /** 累计进过载 / 喷汽的次数（调试 / 测试读） */
  ignitions = 0;
  vents = 0;
  /** 开火把热度烧到过 VentHeat、还没喷过汽 */
  private armed = false;
  /** 距上一口汽的秒数 */
  private sinceVent = 99;
  /** 距上一次换弹结束的秒数（换弹中为 0） */
  private sinceReload = 99;
  /** 正在 emit 的结算里（重入保护） */
  private emitting = false;
  /** 过载这一发命中敌人时迸的金星的颜色（emit 写、onHit 读） */
  private hitColor: number = SUN_RAMP.Gold;
  /** 过载那一发的修饰（复用，避免每发分配） */
  private readonly mods: ShotMods = { mult: 1, pierceBonus: 0, full: false, strength: 1 };
  private readonly hot: ArsenalShot = { inst: null as never, R: null as never, element: 'none', spread: 0, mult: 1, forceCrit: false, consumed: true };
  /** 过载那一发每打中一名敌人：迸一小簇金星（伤害已由弹道结算；没结算 / 打在免疫上的不出） */
  private readonly onHit: HitscanHit = (_enemy: IEnemy, req: DamageRequest, res: DamageResult | null) => {
    if (!res || res.immune || !req.point || !req.direction) return;
    fxExtras(this.ctx)?.sunHit?.(req.point, req.direction, this.hitColor);
  };

  constructor(
    private readonly ctx: GameContext,
    private readonly host: ArsenalHost,
  ) {}

  get overdrive(): boolean {
    return this.heat >= 1;
  }

  /** 过载着而且正在开火（枪模的灵纹跟着快闪） */
  get blazing(): boolean {
    return this.firing && this.heat >= 1;
  }

  /** 这把枪现在的射速倍率（不是升温枪时为 1） */
  rateMult(def: WeaponDef): number {
    return def.ramp ? rampRateMult(def.ramp, this.heat) : 1;
  }

  /** 这把枪现在的枪声音高倍率 */
  pitchMult(def: WeaponDef): number {
    return def.ramp ? 1 + (SUN_RAMP.HotPitch - 1) * clamp01(this.heat) : 1;
  }

  /** 一发：照普通命中扫描打；过载时额外穿透、伤害倍率、粗曳光，枪口一圈日芒、枪声上叠一声脆响，打中敌人迸金星 */
  emit(shot: ArsenalShot): void {
    const ramp = shot.R.def.ramp;
    if (!ramp || !this.overdrive) {
      this.host.hitscan(shot);
      return;
    }
    const ctx = this.ctx;
    const od = ramp.overdrive;
    const color = sunColor(shot.element);
    // 表现先出：之后的结算里万一同步又开一枪（重入），模块级临时量已经用完了
    ctx.player.getAimDirection(_aim);
    fxExtras(ctx)?.sunOverdrive?.(this.host.muzzle(_muzzle), _aim, color, false);
    ctx.audio.play('shot_smg', { volume: SUN_RAMP.CrackVolume, pitch: SUN_RAMP.CrackPitch * (0.96 + Math.random() * 0.08) });

    // 重入时不踩外层正在用的那份修饰（Ballistics 结算到最后还要读 strength）
    const nested = this.emitting;
    const hot: ArsenalShot = nested ? { ...shot } : this.hot;
    const mods: ShotMods = nested ? { mult: 1, pierceBonus: 0, full: false, strength: 1 } : this.mods;
    hot.inst = shot.inst;
    hot.R = shot.R;
    hot.element = shot.element;
    hot.spread = shot.spread;
    hot.mult = shot.mult * od.damageMult;
    hot.forceCrit = shot.forceCrit;
    hot.consumed = shot.consumed;
    mods.pierceBonus = od.pierce;
    mods.strength = SUN_RAMP.OverdriveStrength;
    this.hitColor = color;
    this.emitting = true;
    try {
      this.host.hitscan(hot, mods, this.onHit, od.tracerMult);
    } finally {
      this.emitting = nested;
    }
  }

  /**
   * 每帧（WeaponSystem 的三个出口都会调）：frame = 手上是这把枪时的状态，不是它 / 碎刃 / 空手时为 null。
   * 推进热度，并在进过载、开始回落的那一刻出声出特效；热度够高时让散热片冒火星。dt ≤ 0（暂停）不走
   */
  update(dt: number, frame: ArsenalFrame | null): void {
    if (!(dt > 0)) return;
    if (this.sinceVent < 99) this.sinceVent = Math.min(99, this.sinceVent + dt);
    const ramp = frame ? frame.R.def.ramp : null;
    const prev = this.heat;
    if (!frame || !ramp) {
      // 手上不是它：不出声、不出特效，热度照样往下掉（正常切枪已经由 stop() 清零）
      this.firing = false;
      this.armed = false;
      this.sinceReload = 99;
      if (prev > 0) this.heat = clamp01(prev - dt * SUN_RAMP.AwayCoolRate);
      return;
    }
    // 停火延迟从「最后一发」和「换弹结束」里晚的那个算起：刚换完弹不会立刻掉底火，留 coolDelay 秒给玩家接着打
    this.sinceReload = frame.reloading ? 0 : Math.min(99, this.sinceReload + dt);
    const next = rampStep(ramp, prev, dt, frame.firing, Math.min(frame.sinceShot, this.sinceReload), frame.reloading);
    this.heat = next;
    this.firing = frame.firing;
    if (frame.firing && next >= SUN_RAMP.VentHeat) this.armed = true;
    if (prev < 1 && next >= 1) this.ignite(shotElement(frame));
    else if (next < prev && this.armed) {
      // 开始回落的这一下：散热片合上、喷一口汽（刚喷过就只合上，不再喷）
      this.armed = false;
      if (this.sinceVent >= SUN_RAMP.VentGap) this.vent(prev);
    }
    if (next >= SUN_RAMP.EmberHeat) {
      const fx = fxExtras(this.ctx);
      if (fx?.sunHeat) {
        this.ctx.player.getAimDirection(_aim);
        fx.sunHeat(this.host.muzzle(_muzzle), _aim, next);
      }
    }
  }

  /** 进过载的那一下：散热片弹开的「咔」、一口火、枪模轻震、枪口一圈大日芒 */
  private ignite(element: Element): void {
    const ctx = this.ctx;
    this.ignitions++;
    ctx.audio.play('skill_fire', { volume: SUN_RAMP.IgniteVolume, pitch: SUN_RAMP.IgnitePitch });
    ctx.audio.play('reload_end', { volume: SUN_RAMP.SnapVolume, pitch: SUN_RAMP.SnapPitch });
    this.host.kick(SUN_RAMP.IgniteKickBack, SUN_RAMP.IgniteKickRot);
    ctx.fx.shake(SUN_RAMP.IgniteShake, SUN_RAMP.IgniteShakeTime);
    ctx.player.getAimDirection(_aim);
    fxExtras(ctx)?.sunOverdrive?.(this.host.muzzle(_muzzle), _aim, sunColor(element), true);
  }

  /** 开始回落的那一下：peak = 回落前的热度（越高喷得越多、嘶得越响） */
  private vent(peak: number): void {
    const ctx = this.ctx;
    const k = ventPower(peak);
    if (!(k > 0)) return;
    this.vents++;
    this.sinceVent = 0;
    ctx.audio.play('dash', { volume: SUN_RAMP.HissVolume * k, pitch: SUN_RAMP.HissPitch });
    ctx.audio.play('dry_fire', { volume: SUN_RAMP.ClackVolume, pitch: SUN_RAMP.ClackPitch });
    ctx.player.getAimDirection(_aim);
    fxExtras(ctx)?.sunVent?.(this.host.muzzle(_muzzle), _aim, peak);
  }

  /** 切枪 / 死亡 / 换关：热度清零（不出声、不喷汽：枪正在收下去） */
  stop(): void {
    this.heat = 0;
    this.firing = false;
    this.armed = false;
    this.sinceVent = 99;
    this.sinceReload = 99;
  }
}

/** 这把枪的元素（进过载那一圈日芒的颜色；元素轮转之类每发不同的不管，取实例的） */
function shotElement(frame: ArsenalFrame): Element {
  return frame.inst.element;
}
