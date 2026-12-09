import type { QualityLevel } from './QualityTiers';

/**
 * 首次运行的自动画质（2026-12-09 发布检查：Intel 核显 1080p 默认「高」，第一章房间关约 33 帧、1-4 约 25 帧）。
 *
 * 只判一次：第一次在关里玩着的时候画质还是默认的「高」、也没设 50 帧以下的帧率上限，就量几秒真实帧间隔——
 *  - 进关先热身 {@link AUTO_QUALITY.warmup} 秒（着色器编译、模型上传的卡顿不算），再收 {@link AUTO_QUALITY.frames} 帧取中位数；
 *  - 「高」慢于 38 帧降到「中」，降完热身 2 秒再量一轮，「中」慢于 30 帧再降到「低」；
 *  - 不在玩（菜单、过渡、暂停、页面切走）样本作废、重新热身；单帧超过 {@link AUTO_QUALITY.maxGap} ms 的卡顿不计。
 * 判完（不管降没降）记进设置存档，以后不再动；玩家自己在设置里选的画质（不是「高」）一律不碰。
 */
export const AUTO_QUALITY = {
  warmup: 4,
  rewarm: 2,
  frames: 240,
  maxGap: 200,
  /** 这一档的帧间隔中位数超过它就降一档（毫秒） */
  slowMs: { high: 1000 / 38, medium: 1000 / 30 } as Readonly<Partial<Record<QualityLevel, number>>>,
} as const;

const LOWER: Readonly<Partial<Record<QualityLevel, QualityLevel>>> = { high: 'medium', medium: 'low' };

export interface AutoQualityHost {
  /** 判过了（设置存档里记着） */
  done(): boolean;
  markDone(): void;
  quality(): QualityLevel;
  setQuality(q: QualityLevel): void;
  /** 玩家设的帧率上限（≤ 0 = 不限） */
  frameCap(): number;
  /** 降了一档（提示玩家去哪改回来） */
  lowered(from: QualityLevel, to: QualityLevel, medianMs: number): void;
}

export class AutoQuality {
  private phase: 'idle' | 'warm' | 'sample' | 'off' = 'idle';
  private warmLeft: number = AUTO_QUALITY.warmup;
  private readonly gaps: number[] = [];

  constructor(private readonly host: AutoQualityHost) {}

  /** 判完了（这一局不会再改画质） */
  get finished(): boolean {
    return this.phase === 'off';
  }

  /** 每帧调：gapMs = 这一帧和上一帧的真实间隔；playing = 在关里玩着、页面看得见 */
  frame(gapMs: number, playing: boolean): void {
    if (this.phase === 'off') return;
    if (this.phase === 'idle') {
      if (this.host.done()) { this.phase = 'off'; return; }
      const cap = this.host.frameCap();
      if (this.host.quality() !== 'high' || (cap > 0 && cap < 50)) { this.finish(); return; }
      this.phase = 'warm';
    }
    if (!playing) {
      this.gaps.length = 0;
      this.warmLeft = Math.max(this.warmLeft, AUTO_QUALITY.rewarm);
      this.phase = 'warm';
      return;
    }
    if (!(gapMs > 0) || gapMs > AUTO_QUALITY.maxGap) return;
    if (this.phase === 'warm') {
      this.warmLeft -= gapMs / 1000;
      if (this.warmLeft <= 0) this.phase = 'sample';
      return;
    }
    this.gaps.push(gapMs);
    if (this.gaps.length < AUTO_QUALITY.frames) return;
    const sorted = [...this.gaps].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    this.gaps.length = 0;
    const q = this.host.quality(), next = LOWER[q], slow = AUTO_QUALITY.slowMs[q];
    if (!next || slow === undefined || median <= slow) { this.finish(); return; }
    this.host.setQuality(next);
    this.host.lowered(q, next, median);
    if (!LOWER[next]) { this.finish(); return; }
    this.warmLeft = AUTO_QUALITY.rewarm;
    this.phase = 'warm';
  }

  private finish(): void {
    this.phase = 'off';
    this.host.markDone();
  }
}
