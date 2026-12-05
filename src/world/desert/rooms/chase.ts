import * as THREE from 'three';
import type { GameContext, IEnemy } from '../../../core/types';
import type { TributeOstrich } from '../../../enemies/types/TributeOstrich';
import type { VaultPlan } from './play';

/**
 * 「追贡」（金色裂缝后面的天井贡场，2026-12-05）：放出一只驮着四罐贡品的贡鸵，绕着岩台跑。
 * 用户定的规则：「这个怪物只有极小的攻击性，但是血量极其厚或者跑得快，玩家要想办法在限时的时间内击杀才会掉落丰厚奖励」。
 *  - 进来 0.6 秒后它在跑道那头现身，昂头叫一声起跑——从它起跑开始掐表（plan.seconds）；
 *  - 血条用首领血条（刻度 = 四只贡罐的阈值），副标题是倒计时和剩几只罐；
 *  - 限时里杀掉 = 成（奖励由房间运行时出）；到点它冲向尽头墙上的金缝，钻进去之前还能杀（绝杀照算），钻进去 = 没成。
 * 罐子里的金币是打到阈值当场洒的（贡鸵自己管），没成也留在跑道上。
 */
export interface ChaseSite {
  /** 环形跑道（首尾相接） */
  track: THREE.Vector3[];
  /** 贡鸵的出生点、它逃跑要钻的缝 */
  runner: THREE.Vector3;
  escape: THREE.Vector3;
}

type Runner = IEnemy & Pick<TributeOstrich, 'bdef' | 'escaped' | 'jarsBroken' | 'setTrack' | 'escapeTo'>;

/** 进来多久放鸟；放出来多久起跑（出生显形 0.7 s + 昂头叫 1.1 s） */
const SPAWN_AT = 0.6;
const START_DELAY = 1.8;

export class ChaseChallenge {
  private bird: Runner | null = null;
  private clock = 0;
  private left: number;
  private started = false;
  private fled = false;
  private over = false;
  private lastTick = 99;

  constructor(private readonly ctx: GameContext, private readonly plan: VaultPlan, private readonly site: ChaseSite, private readonly finish: (killed: boolean, jars: number) => void) {
    this.left = plan.seconds;
    ctx.fx?.groundWarning?.(site.runner, 2.4, SPAWN_AT + 0.2, 0xffc24a);
  }

  /** 0..1：最后 10 秒越来越急，它开始逃 = 1（尽头墙上那道缝跟着亮） */
  get urgency(): number {
    if (this.over) return 0;
    if (this.fled) return 1;
    return this.started ? Math.min(1, Math.max(0, 1 - this.left / 10)) : 0;
  }

  update(dt: number): void {
    if (this.over) return;
    this.clock += dt;
    const ctx = this.ctx;
    if (!this.bird) {
      if (this.clock < SPAWN_AT) return;
      const e = ctx.enemies.spawn(this.plan.runner ?? 'tribute_ostrich', { position: this.site.runner.clone(), level: ctx.run?.difficulty });
      // 没生出来（不该发生）：按跑了算，别把人卡在挑战里
      if (!e) { this.end(false); return; }
      this.bird = e as Runner;
      this.bird.setTrack?.(this.site.track);
      this.bird.bdef.title = `限时 ${Math.ceil(this.left)} 秒 · 杀掉它，整驮贡品归你`;
      ctx.ui?.setBoss?.(e);
      return;
    }
    const b = this.bird;
    // 死了 = 成；钻缝跑了（escaped）= 没成
    if (!b.alive) { this.end(!b.escaped); return; }
    if (!ctx.player.alive) return;
    if (!this.started) {
      if (this.clock < SPAWN_AT + START_DELAY) return;
      this.started = true;
    }
    if (this.fled) return;
    this.left -= dt;
    const sec = Math.max(0, Math.ceil(this.left));
    b.bdef.title = `还剩 ${sec} 秒 · 贡罐 ${4 - b.jarsBroken} 只`;
    if (sec <= 5 && sec > 0 && sec !== this.lastTick) {
      this.lastTick = sec;
      ctx.audio?.play?.('telegraph', { volume: 0.7, pitch: 1.25 });
    }
    if (this.left > 0) return;
    this.fled = true;
    b.escapeTo(this.site.escape);
    // 血条这时就收：它钻进缝里不是「击破」（血条在首领死后会自己留 1.6 秒「已击破」）
    ctx.ui?.setBoss?.(null);
    ctx.ui?.toast?.('时间到——贡鸵冲向那道金缝，钻进去之前还来得及', '#ff8a6a');
  }

  private end(killed: boolean): void {
    if (this.over) return;
    this.over = true;
    if (!killed) this.ctx.ui?.setBoss?.(null);
    this.finish(killed, this.bird?.jarsBroken ?? 0);
  }

  dispose(): void {
    if (this.over) return;
    this.over = true;
    this.ctx.ui?.setBoss?.(null);
  }
}
