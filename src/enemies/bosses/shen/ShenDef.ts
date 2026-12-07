/**
 * 蜃（海市主；第一章关底三选一之一，docs/ch1-elites-bosses.md「首领」）：壳上驮着一座海市蜃楼的巨蚌，场地是干涸的月牙泉——一片盐湖。
 *   · 壳合着刀枪不入（打在壳上迸盐屑、不掉血）；出招时张壳，蜃珠露出来是弱点（爆头），打壳只吃三成五；
 *   · 一阶段：合壳震、蜃珠光（横扫，真掩体挡得住）、蜃泡、海市（浮起四座假楼——看着能躲，挡不住珠光）；
 *   · 二阶段（60%）海市蜃楼：加幻影（两只一模一样的蚌，没有影子、子弹穿过去）；
 *   · 三阶段（30%）蜃气弥天：幻影三只、出招更密；
 *   · 破防条只在壳张着时填：满了壳被撑开 4 s（承伤 × 1.3）。
 * 数值：1-4（难度 1.48）定档 7000 生命 + 3200 护盾（旱魃是 7700 + 3850：蜃有一半时间壳合着打不动）。
 * 底座借第四章领主的 LordBrain（原生骨架、登场 / 死亡演出、破防条），但不是领主：lordLevel = null、不按 4-1 换算。
 */
import { bossPhase, bossVitals, breakBarDef } from '../framework/BossDef';
import { LordDef } from '../lords/LordDef';
import { SHEN_PLANS, ShenPalette } from './ShenPlans';

export class ShenDef extends LordDef {
  static readonly Id = 'boss_shen';
  static readonly FormId = 'shen';
  static readonly PrefabId = 'SK_Boss_Shen';
  static readonly Difficulty = 1.48;
  static readonly TierHp = 7000;
  static readonly TierShield = 3200;
  static readonly MirageAt = 0.6;
  static readonly HazeAt = 0.3;

  /** 模型放大倍数（程序化的蚌 3.97 m 高、6.4 m 宽 → 场上 5.6 m 高、9 m 宽） */
  modelScale = 1.42;
  /** 壳张开多少算露出蜃珠（0 = 合上，1 = 建模时的半开 24°） */
  exposedAt = 0.35;
  /** 打在张开的壳上的倍率；壳合着时打不动 */
  shellTaken = 0.35;
  /** 慢慢转身朝人（度 / 秒） */
  turnRate = 22;

  constructor() {
    super();
    this.id = ShenDef.Id;
    this.name = '蜃';
    this.title = '海市主';
    this.prefab = '';
    this.lordLevel = null;
    this.webHp = ShenDef.TierHp;
    this.vitals = bossVitals(ShenDef.TierHp / ShenDef.Difficulty, ShenDef.TierShield / ShenDef.Difficulty);
    this.tiers.push({ difficulty: ShenDef.Difficulty, vitals: bossVitals(ShenDef.TierHp, ShenDef.TierShield) });
    this.damage = 15;
    this.speed = 0;
    this.element = 'none';
    this.color = ShenPalette.Mirage;
    this.core = ShenPalette.Pearl;
    this.edge = ShenPalette.Shell;
    this.warnColor = ShenPalette.Warn;
    this.radius = 4.2;
    this.height = 4.5;
    this.repeatWeight = 0.3;
    this.phaseCinematic = false;
    this.summonCap = 0;
    this.rewards.chest = 'weapon';

    this.forms.push({ id: ShenDef.FormId, name: null, prefab: ShenDef.PrefabId, scale: 1, proxyPrefab: 'SK_Enemy_FrostCrab', proxyScale: 2.4, weakBone: 'pearl', weakRadius: 1.0 });
    this.phases.push(bossPhase({ at: ShenDef.MirageAt, seconds: 2.8, anim: '', sfx: 'boss_roar', shake: 0.4, toast: '二 · 海市蜃楼', restScale: 0.85, firstMove: 'illusion' }));
    this.phases.push(bossPhase({ at: ShenDef.HazeAt, seconds: 2.6, anim: '', sfx: 'boss_roar', shake: 0.5, toast: '三 · 蜃气弥天', restScale: 0.7, firstMove: 'city' }));

    this.breakBar = breakBarDef({
      max: 1100, seconds: 4, pose: '', label: '撑开', takenMult: 1.3,
      // 只在壳张着的时候填（打在合着的壳上不算）
      fillWhen: (b) => ((b as { open?: number } | null)?.open ?? 0) > this.exposedAt,
    });

    for (const p of SHEN_PLANS) this.moves.push({ ...p.spec });

    this.enrageAfter = 240;
    this.enrageToast = '蜃气翻涌——它急了！';
    this.intro.seconds = 5.2;
    this.intro.anim = '';
    this.intro.sfx = null;
    this.intro.shake = 0;
    this.intro.firstRest = 1.0;

    this.deathAnim = '';
    const d = this.death;
    d.name = '蜃 · 海市散';
    d.cardTitle = '蜃 · 海市散';
    d.cardSub = '盐湖里又有了水';
    d.epithet = '第一章 · 鸣沙山月牙泉';
    d.radius = 17;
    d.height = 6;
    d.lookHeight = 2;
    d.orbitFrom = -0.4;
    d.orbitTo = 0.6;
  }
}
