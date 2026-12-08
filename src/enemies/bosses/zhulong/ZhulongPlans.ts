/**
 * 烛龙的招式和昼夜的纯数据（docs/ch1-elites-bosses.md「首领 · 烛龙」）。数值是难度 1 的网页值（招式里经 LordMove.dmg 换算）。
 */
import { bossMove } from '../framework/BossDef';

export const ZhulongPalette = {
  Eye: 0xfff2b0, EyeHot: 0xffffff, Sun: 0xffd27a, Frost: 0xbfe8ff, FrostCore: 0xf2fbff, Heat: 0xff7a2a, HeatMid: 0xffb050, HeatCore: 0xfff0c0,
  Band: 0xffc850, Fin: 0xa81c1c, Pillar: 0xcbb08a, Salt: 0xeeeaf0, Night: 0x5a78c8, Warn: 0xffa040,
} as const;

/** 昼夜：睁眼是白昼（日光灼人，躲进石柱的影子），闭眼是黑夜（只看得见发光的东西，沙魇出来）。秒数按阶段 */
export const ZhulongCycle = {
  /** 白昼 / 黑夜各持续多久（一、二、三阶段） */
  Day: [13, 10, 8] as const,
  Night: [9, 9, 8] as const,
  /** 天亮 / 天黑的过渡（睁眼、闭眼） */
  Turn: 1.4,
  /** 白昼：太阳推到多高（度）、亮度倍率；黑夜的亮度倍率 */
  DayElevation: 62, DayBright: 1.35, NightDim: 0.12,
  /** 黑夜里环境光（天光、雾色）最暗留几成（旱魃的日蚀留三成，这里是真的夜） */
  NightEnv: 0.1,
  /** 黑夜里整幅画面的后曝光（档，−1.5 ≈ 三成五） */
  NightExposure: -1.5,
  /** 日光灼人：在太阳底下多久开始烫（秒）、每 0.5 s 一跳的伤害（网页值） */
  BurnGrace: 1.2, BurnTick: 0.5, BurnDamage: 3.2,
  /** 黑夜叫出几只沙魇（一、二、三阶段） */
  Wraiths: [2, 3, 4] as const,
} as const;

/** 吹气为冬：仰头一吸，朝人吹出一扇寒气（50°、22 m），冻住的人走不快；地上结几块霜 */
export const ZhulongFrostPlan = {
  id: 'frost', name: '吹气为冬', Half: 20, Range: 22, Tick: 0.25, WebDamage: 2.5, Slow: 0.35, SlowSeconds: 2.5,
  /** 吐息追人的速度（度 / 秒，冬夏共用）：横着跑能跑出锥子 */
  Track: 8,
  spec: bossMove({ id: 'frost', name: '吹气为冬', windup: 1.0, active: 1.6, recover: 1.0, cooldown: 11, recovery: 1.2, weight: 1 }),
};

/** 呼气为夏：一口热风（45°、22 m），烫人、地上烧几片 */
export const ZhulongHeatPlan = {
  id: 'heat', name: '呼气为夏', Half: 18, Range: 22, Tick: 0.25, WebDamage: 3,
  spec: bossMove({ id: 'heat', name: '呼气为夏', windup: 1.0, active: 1.4, recover: 1.0, cooldown: 11, recovery: 1.2, weight: 1 }),
};

/** 尾扫：盘在湖底的尾巴抬起来、贴地扫过 110°（尾梢细，跳得过） */
export const ZhulongSweepPlan = {
  id: 'sweep', name: '尾扫', Swing: 1.9, WebDamage: 12,
  spec: bossMove({ id: 'sweep', name: '尾扫', windup: 1.1, active: 1.0, recover: 0.9, cooldown: 7, recovery: 0.8, weight: 1.1 }),
};

/** 目光（二阶段起，只在白昼）：两眼射出一道日光横扫，掩体挡得住 */
export const ZhulongGlarePlan = {
  id: 'glare', name: '烛照', Arc: 90, Range: 52, Radius: 0.8, Tick: 0.25, WebDamage: 6,
  spec: bossMove({ id: 'glare', name: '烛照', windup: 1.2, active: 2.2, recover: 1.0, cooldown: 10, recovery: 0.8, weight: 1.2, minPhase: 1 }),
};

export const ZHULONG_PLANS = [ZhulongFrostPlan, ZhulongHeatPlan, ZhulongSweepPlan, ZhulongGlarePlan];
