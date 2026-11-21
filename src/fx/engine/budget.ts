/**
 * 同屏粒子总预算（Unity FxBudget）：上限、每种风格的上限倍率、贴花上限都跟画质档（core/QualityTiers.ts）走。
 * 闸门只在快满时砍：存活 + 本帧已发 ≤ 上限 75% 全放行，之后线性砍到满了砍光；单颗闪光核心（essential）总是放行。
 */
import type { QualityProfile } from '../../core/QualityTiers';

/** FxBudget.Scale：纯函数（测试照 FxTests.BudgetCutsOnlyNearTheCap） */
export function budgetScale(requested: number, essential: boolean, used: number, cap: number): number {
  if (requested <= 0) return 0;
  if (essential || used <= Math.trunc((cap * 3) / 4)) return requested;
  const k = Math.min(1, Math.max(0, (cap - used) / (cap * 0.25)));
  return roundHalfEven(requested * k);
}

/** Mathf.RoundToInt（银行家舍入，同 .NET Math.Round 默认） */
export function roundHalfEven(v: number): number {
  const f = Math.floor(v), d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export class FxBudget {
  /** 上一帧末的同屏存活粒子数 */
  live = 0;
  peak = 0;
  dropped = 0;
  private emitted = 0;
  private frame = -1;

  constructor(private readonly profile: () => QualityProfile) {}

  get particleCap(): number { return this.profile().particleCap; }
  get styleCapScale(): number { return this.profile().styleCapScale; }
  get decalCap(): number { return this.profile().decalCap; }
  get density(): number { return this.profile().particleDensity; }
  get statusEmitPerFrame(): number { return this.profile().statusEmitPerFrame; }

  /** 申请发 requested 颗：返回实际放行的颗数（frame = 当前帧号） */
  allow(requested: number, essential: boolean, frame: number): number {
    if (requested <= 0) return 0;
    if (frame !== this.frame) {
      this.frame = frame;
      this.emitted = 0;
    }
    const allow = budgetScale(requested, essential, this.live + this.emitted, this.particleCap);
    if (allow < requested) this.dropped += requested - allow;
    this.emitted += allow;
    return allow;
  }

  resetPeak(): void {
    this.peak = this.live;
    this.dropped = 0;
  }
}
