/**
 * 网页原创枪的机制总入口：WeaponSystem 只认识这一个类（测试给它打一个桩就够），两把枪（连珠雷铳 / 回雪环刃）的机制各在自己的模块里。
 * 2026-12-01 删掉了另外两把（升温过载的机铳、黏附引线的钉铳）：跟着删的有射速倍率 / 枪声音高倍率 / HUD 热度计量（rateMult / pitchMult /
 * gauge / gaugeLabel）和每帧的武器状态参数（update 的 frame）。
 *
 * WeaponSystem 里的钩子（都已接好，机制模块不用再改 WeaponSystem）：
 *   · 构造：new Arsenal(ctx, host)——host 是弹道 / 枪口 / 退弹 / 枪模轻震那几样（./shared.ts 的 ArsenalHost）；
 *   · shoot() 的分派链：flame 分支之后 `else if (this.arsenal.handles(def)) this.arsenal.emit({ inst, R, element, spread, mult, forceCrit, consumed })`
 *     ——扣弹、传说特性、元素、后坐 / 枪声 / 屏震、weapon:fired 事件都还是 shoot() 管，这里只管「这一发怎么打出去」
 *     （consumed = 这一发扣没扣弹：无限弹药 / 传说「无尽」免耗时为 false）；
 *   · handleEmpty（弹匣打空）：{@link Arsenal.awaiting} 为真时不自动换弹（回雪环刃还有环刃在外面）；
 *   · update 的三个出口（常规 / 碎刃 / 空手）都调 {@link Arsenal.update}；
 *   · stopActions（切枪 / 换枪 / 死亡 / 换关）→ {@link Arsenal.stop}；clear（换关）→ {@link Arsenal.clear}；
 *     game:stateChanged 离开 playing（暂停 / 弹窗）→ {@link Arsenal.pause}；
 *   · updateViewmodel → {@link Arsenal.writeView} 写 ViewmodelState 的 bladeOut / sinceCatch / ammoFrac。
 *
 * 加新的原创枪：写自己的模块（xxxHandles + 类），在这里 new 出来，再往 handles / emit / update / stop / clear 各加一行。
 */
import type { GameContext, WeaponInstance } from '../../core/types';
import type { ViewmodelState } from '../Viewmodel';
import type { WeaponDef } from '../WeaponDefs';
import { ArcChain, arcChainHandles } from './ArcChain';
import { GlaiveReturn, glaiveHandles, rackEmpty } from './GlaiveReturn';
import type { ArsenalHost, ArsenalShot } from './shared';

export class Arsenal {
  /** 连珠雷铳 */
  readonly arc: ArcChain;
  /** 回雪环刃 */
  readonly glaive: GlaiveReturn;

  constructor(ctx: GameContext, host: ArsenalHost) {
    this.arc = new ArcChain(ctx, host);
    this.glaive = new GlaiveReturn(ctx, host);
  }

  /** 这把枪的「一发怎么打出去」归这里管（原创枪之一） */
  handles(def: WeaponDef | null | undefined): boolean {
    return arcChainHandles(def) || glaiveHandles(def);
  }

  /** 打出一发（WeaponSystem.shoot 的分派链）；不归这里管的枪返回 false，什么都不做 */
  emit(shot: ArsenalShot): boolean {
    const def = shot.R.def;
    if (arcChainHandles(def)) this.arc.emit(shot);
    else if (glaiveHandles(def)) this.glaive.emit(shot);
    else return false;
    return true;
  }

  /**
   * 弹匣空了也先别自动换弹：这把枪打出去的东西还会把弹药送回来（回雪环刃还有环刃在外面飞，接住就有得掷）。
   * WeaponSystem.handleEmpty 问；手动按 R 不受影响
   */
  awaiting(inst: WeaponInstance, def: WeaponDef): boolean {
    return glaiveHandles(def) && this.glaive.airborne(inst.uid) > 0;
  }

  /** 每帧：飞着的环刃、排队的电弧不论手上拿什么（普通枪 / 碎刃 / 空手）都照常推进 */
  update(dt: number): void {
    this.arc.update(dt);
    this.glaive.update(dt);
  }

  /** 写第一人称状态：def / shown = 当前显示的那把（切枪收放中可能是收起来的那把），magCap = 它的弹匣容量 */
  writeView(s: ViewmodelState, def: WeaponDef, shown: WeaponInstance, magCap: number): void {
    s.ammoFrac = magCap > 0 ? Math.min(1, Math.max(0, shown.mag / magCap)) : 0;
    const glaive = glaiveHandles(def);
    s.bladeOut = glaive && rackEmpty(shown.mag, this.glaive.sinceThrow);
    s.sinceCatch = glaive ? this.glaive.sinceCatch : 99;
  }

  /**
   * 切枪 / 换枪 / 死亡 / 换关：清掉「拿在手上才有」的持续状态。已经打出去的（环刃、电弧）不动。
   * 现有两把枪没有这种状态（原来只有被删的那把机铳的热度要清），留作生命周期钩子，同 {@link Arsenal.pause}
   */
  stop(): void {}

  /** 暂停 / 弹窗（离开 playing）：这期间 update 不跑；按住类的状态要在这里作废的写在这儿 */
  pause(): void {}

  /** 换关 / 回菜单：全部清空（飞着的环刃由 ProjectileSystem.clear 回收） */
  clear(): void {
    this.arc.clear();
    this.glaive.clear();
  }
}
