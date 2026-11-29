/**
 * 网页原创枪的机制总入口：WeaponSystem 只认识这一个类（测试给它打一个桩就够），四把枪的机制各在自己的模块里。
 *
 * WeaponSystem 里的钩子（都已接好，机制模块不用再改 WeaponSystem）：
 *   · 构造：new Arsenal(ctx, host)——host 是弹道 / 枪口 / 退弹 / 枪模轻震那几样（./shared.ts 的 ArsenalHost）；
 *   · shoot() 的分派链：flame 分支之后 `else if (this.arsenal.handles(def)) this.arsenal.emit({ inst, R, element, spread, mult, forceCrit, consumed })`
 *     ——扣弹、传说特性、元素、后坐 / 枪声 / 屏震、weapon:fired 事件都还是 shoot() 管，这里只管「这一发怎么打出去」
 *     （consumed = 这一发扣没扣弹：无限弹药 / 传说「无尽」免耗时为 false）；
 *   · handleEmpty（弹匣打空）：{@link Arsenal.awaiting} 为真时不自动换弹（回雪环刃还有环刃在外面）；
 *   · autoFire 的射击间隔 = 1 / (rate × {@link Arsenal.rateMult})；枪声音高 × {@link Arsenal.pitchMult}；
 *   · update 的三个出口（常规 / 碎刃 / 空手）都调 {@link Arsenal.update}，后两个传 null；
 *   · stopActions（切枪 / 换枪 / 死亡 / 换关）→ {@link Arsenal.stop}；clear（换关）→ {@link Arsenal.clear}；
 *     game:stateChanged 离开 playing（暂停 / 弹窗）→ {@link Arsenal.pause}；
 *   · chargeProgress / gaugeLabel（HUD 计量）→ {@link Arsenal.gauge} / {@link Arsenal.gaugeLabel}；
 *   · updateViewmodel → {@link Arsenal.writeView} 写 ViewmodelState 的 heat / overdrive / bladeOut / sinceCatch / ammoFrac。
 *
 * 加新的原创枪：写自己的模块（xxxHandles + 类），在这里 new 出来，再往 handles / emit / update / stop / clear 各加一行。
 */
import type { GameContext, WeaponInstance } from '../../core/types';
import type { ViewmodelState } from '../Viewmodel';
import type { WeaponDef } from '../WeaponDefs';
import { ArcChain, arcChainHandles } from './ArcChain';
import { Firecracker, firecrackerHandles } from './Firecracker';
import { GlaiveReturn, glaiveHandles, rackEmpty } from './GlaiveReturn';
import { SunRamp, sunRampHandles } from './SunRamp';
import type { ArsenalFrame, ArsenalHost, ArsenalShot } from './shared';

/** 逐日机铳热度在 HUD 上的名字（IWeaponSystem.gaugeLabel） */
export const HEAT_LABEL = '热度';

export class Arsenal {
  /** 连珠雷铳 */
  readonly arc: ArcChain;
  /** 回雪环刃 */
  readonly glaive: GlaiveReturn;
  /** 爆竹钉铳 */
  readonly cracker: Firecracker;
  /** 逐日机铳 */
  readonly sun: SunRamp;

  constructor(ctx: GameContext, host: ArsenalHost) {
    this.arc = new ArcChain(ctx, host);
    this.glaive = new GlaiveReturn(ctx, host);
    this.cracker = new Firecracker(ctx, host);
    this.sun = new SunRamp(ctx, host);
  }

  /** 这把枪的「一发怎么打出去」归这里管（四把原创枪之一） */
  handles(def: WeaponDef | null | undefined): boolean {
    return arcChainHandles(def) || glaiveHandles(def) || firecrackerHandles(def) || sunRampHandles(def);
  }

  /** 打出一发（WeaponSystem.shoot 的分派链）；不归这里管的枪返回 false，什么都不做 */
  emit(shot: ArsenalShot): boolean {
    const def = shot.R.def;
    if (arcChainHandles(def)) this.arc.emit(shot);
    else if (glaiveHandles(def)) this.glaive.emit(shot);
    else if (firecrackerHandles(def)) this.cracker.emit(shot);
    else if (sunRampHandles(def)) this.sun.emit(shot);
    else return false;
    return true;
  }

  /** 射速倍率（逐日机铳按热度；其余 1） */
  rateMult(def: WeaponDef): number {
    return sunRampHandles(def) ? this.sun.rateMult(def) : 1;
  }

  /** 枪声音高倍率（逐日机铳随热度升；其余 1） */
  pitchMult(def: WeaponDef): number {
    return sunRampHandles(def) ? this.sun.pitchMult(def) : 1;
  }

  /** HUD 计量 0..1（逐日机铳的热度；没有计量的枪为 0） */
  gauge(def: WeaponDef): number {
    return sunRampHandles(def) ? this.sun.heat : 0;
  }

  /** HUD 计量的名字；没有计量的枪为 undefined（界面用缺省的「蓄力」） */
  gaugeLabel(def: WeaponDef): string | undefined {
    return sunRampHandles(def) ? HEAT_LABEL : undefined;
  }

  /**
   * 弹匣空了也先别自动换弹：这把枪打出去的东西还会把弹药送回来（回雪环刃还有环刃在外面飞，接住就有得掷）。
   * WeaponSystem.handleEmpty 问；手动按 R 不受影响
   */
  awaiting(inst: WeaponInstance, def: WeaponDef): boolean {
    return glaiveHandles(def) && this.glaive.airborne(inst.uid) > 0;
  }

  /** 每帧：frame = 手上是普通枪时的武器状态（碎刃 / 空手为 null）。飞着的环刃、挂着的爆竹、排队的电弧不论手上拿什么都照常推进 */
  update(dt: number, frame: ArsenalFrame | null): void {
    this.arc.update(dt);
    this.glaive.update(dt);
    this.cracker.update(dt);
    this.sun.update(dt, frame && sunRampHandles(frame.R.def) ? frame : null);
  }

  /** 写第一人称状态：def / shown = 当前显示的那把（切枪收放中可能是收起来的那把），magCap = 它的弹匣容量 */
  writeView(s: ViewmodelState, def: WeaponDef, shown: WeaponInstance, magCap: number): void {
    s.ammoFrac = magCap > 0 ? Math.min(1, Math.max(0, shown.mag / magCap)) : 0;
    const sun = sunRampHandles(def);
    s.heat = sun ? this.sun.heat : 0;
    s.overdrive = sun && this.sun.overdrive;
    // 过载着连射：算「持续开火」（灵纹跟着快闪；s.firing 由 WeaponSystem 在调这里之前赋过值，这里只往上或）
    if (sun && this.sun.blazing) s.firing = true;
    const glaive = glaiveHandles(def);
    s.bladeOut = glaive && rackEmpty(shown.mag, this.glaive.sinceThrow);
    s.sinceCatch = glaive ? this.glaive.sinceCatch : 99;
  }

  /** 切枪 / 换枪 / 死亡 / 换关：清掉「拿在手上才有」的持续状态（热度）。已经打出去的（环刃、爆竹、电弧）不动 */
  stop(): void {
    this.sun.stop();
  }

  /** 暂停 / 弹窗（离开 playing）：这期间 update 不跑；按住类的状态要在这里作废的写在这儿（热度照留，回来接着掉） */
  pause(): void {}

  /** 换关 / 回菜单：全部清空（飞着的环刃由 ProjectileSystem.clear 回收） */
  clear(): void {
    this.arc.clear();
    this.glaive.clear();
    this.cracker.clear();
    this.sun.stop();
  }
}
