/**
 * 烛龙（第一章关底三选一之一，docs/ch1-elites-bosses.md「首领」）：《山海经·大荒北经》「人面蛇身而赤……其瞑乃晦，其视乃明」。
 * 一条赤蛇盘在干涸的月牙泉（盐碛）正中的石柱上，人脸从盘起的身子上抬起来。
 *   · 睁眼是白昼：日光灼人（站在太阳底下一阵就开始烫），躲进石柱、盐柱、它身子的影子里；眼睛是弱点（爆头）。
 *   · 闭眼是黑夜：天暗下来，只看得见发光的东西——身上的金箍亮起来（打金箍算爆头），沙魇从盐里钻出来（身上带着光）。
 *   · 吹气为冬（寒气、走不快）、呼气为夏（热风、烧地）、尾扫（贴地扫过，跳过）；二阶段起白昼里两眼射日光横扫。
 * 数值：1-4（难度 1.48）定档 7400 生命 + 3400 护盾。底座借第四章领主的 LordBrain，不按领主换算。
 */
import { bossPhase, bossVitals } from '../framework/BossDef';
import { LordDef } from '../lords/LordDef';
import { ZHULONG_PLANS, ZhulongPalette } from './ZhulongPlans';

export class ZhulongDef extends LordDef {
  static readonly Id = 'boss_zhulong';
  static readonly FormId = 'zhulong';
  static readonly PrefabId = 'SK_Boss_Zhulong';
  static readonly Difficulty = 1.48;
  static readonly TierHp = 7400;
  static readonly TierShield = 3400;

  /** 头颈模型放大倍数（模型 5 m → 7.5 m；金箍半径 0.95 → 1.43 m = 身子半径） */
  modelScale = 1.5;
  /** 打在身子上（金箍以外）的倍率；黑夜里打脸的倍率 */
  bodyTaken = 0.25;
  nightFace = 0.4;
  /** 头最多偏离「朝外」多少度（再转就转进石柱里了） */
  maxTurn = 100;
  turnRate = 30;

  constructor() {
    super();
    this.id = ZhulongDef.Id;
    this.name = '烛龙';
    this.title = '人面蛇身 · 其瞑乃晦';
    this.prefab = '';
    this.lordLevel = null;
    this.webHp = ZhulongDef.TierHp;
    this.vitals = bossVitals(ZhulongDef.TierHp / ZhulongDef.Difficulty, ZhulongDef.TierShield / ZhulongDef.Difficulty);
    this.tiers.push({ difficulty: ZhulongDef.Difficulty, vitals: bossVitals(ZhulongDef.TierHp, ZhulongDef.TierShield) });
    this.damage = 15;
    this.speed = 0;
    this.element = 'fire';
    this.color = ZhulongPalette.Sun;
    this.core = ZhulongPalette.Eye;
    this.edge = ZhulongPalette.Fin;
    this.warnColor = ZhulongPalette.Warn;
    this.radius = 2.5;
    this.height = 6;
    this.repeatWeight = 0.3;
    this.summonCap = 6;
    this.rewards.chest = 'weapon';

    this.forms.push({ id: ZhulongDef.FormId, name: null, prefab: ZhulongDef.PrefabId, scale: 1, proxyPrefab: 'SK_Enemy_FrostCrab', proxyScale: 2.4, weakBone: 'eyes', weakRadius: 0.6 });
    this.phases.push(bossPhase({ at: 0.6, seconds: 2.6, anim: '', sfx: 'boss_roar', shake: 0.45, toast: '二 · 晦明', restScale: 0.85, firstMove: 'glare' }));
    this.phases.push(bossPhase({ at: 0.3, seconds: 2.6, anim: '', sfx: 'boss_roar', shake: 0.55, toast: '三 · 烛九阴', restScale: 0.7 }));

    for (const p of ZHULONG_PLANS) this.moves.push({ ...p.spec });

    this.enrageAfter = 240;
    this.enrageToast = '烛龙睁大了眼——日光如火！';
    this.intro.seconds = 5.4;
    this.intro.anim = '';
    this.intro.sfx = null;
    this.intro.shake = 0;
    this.intro.firstRest = 1.2;

    this.deathAnim = '';
    const d = this.death;
    d.name = '烛龙 · 长瞑';
    d.cardTitle = '烛龙 · 长瞑';
    d.cardSub = '天光照常';
    d.epithet = '第一章 · 鸣沙山月牙泉';
    // 死亡镜头的看点 = 倒下那一刻的「身体中心」（Zhulong.getBodyCenter = 头心，离地约 10 m）+ lookHeight − 1.5：
    // 机位比头略高、离 18 m，看点在头心下一点（头垂下来、整条往盐里沉）
    d.radius = 18;
    d.height = 2.2;
    d.lookHeight = 0.6;
    d.orbitFrom = -0.4;
    d.orbitTo = 0.6;
  }
}
