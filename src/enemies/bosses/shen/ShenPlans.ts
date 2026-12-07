/**
 * 蜃五招的纯数据（docs/ch1-elites-bosses.md「首领 · 蜃」）。数值是难度 1 的网页值（招式里经 LordMove.dmg 换算成本首领的伤害）。
 */
import { bossMove } from '../framework/BossDef';

/** 盐湖与海市的色板 */
export const ShenPalette = {
  Pearl: 0xfff0c4, PearlHot: 0xffffff, Mirage: 0xffd890, Vapour: 0xfff0e8, Salt: 0xf2eef4,
  Nacre: 0xf6c8c8, Beam: 0xffe6a0, Warn: 0xffb04a, Shell: 0xe8d2b0,
} as const;

/**
 * 合壳震（clap）：壳缝里白光一亮，「啪」地合上，一圈冲击波贴地推到 26 m（跳过）；合上之后又张开半拍——张开那半拍是窗口
 */
export const ShenClapPlan = {
  id: 'clap', name: '合壳震', Range: 26, Speed: 13, WebDamage: 14, Width: 1.1,
  spec: bossMove({ id: 'clap', name: '合壳震', windup: 0.9, active: 0.5, recover: 1.0, cooldown: 6, recovery: 0.8, weight: 1 }),
};

/**
 * 蜃珠光（beam）：壳张大、蜃珠升起蓄光 1.3 s（地上一条线指着人），然后一道光从珠里射出、横扫 100°（2.4 s）。
 * 墙、盐柱、残垣挡得住；海市的假楼挡不住（光直接穿过去）。收招 1.4 s 壳还张着——打珠
 */
export const ShenBeamPlan = {
  id: 'beam', name: '蜃珠光', Charge: 1.3, Sweep: 2.4, Arc: 100, Range: 48, Radius: 0.75, Tick: 0.25, WebDamage: 7,
  spec: bossMove({ id: 'beam', name: '蜃珠光', windup: 1.3, active: 2.4, recover: 1.4, cooldown: 9, recovery: 0.8, weight: 1.3 }),
};

/** 蜃泡（bubbles）：张壳吐五个蜃气泡，落在人脚下和四周（带提前量），落地炸开、留一摊蜃气 4 s（站在里面每 0.5 s 掉一点） */
export const ShenBubblePlan = {
  id: 'bubbles', name: '蜃泡', Count: 5, Flight: 1.15, Splash: 2.3, WebDamage: 10, Pool: 2.2, PoolSeconds: 4, PoolDamage: 2.5,
  spec: bossMove({ id: 'bubbles', name: '蜃泡', windup: 0.7, active: 1.0, recover: 1.0, cooldown: 5, recovery: 0.7, weight: 1 }),
};

/**
 * 海市（city）：壳合着，从壳缝里呼出蜃气，人四周 6–11 m 浮起四座假楼（城楼、塔、圆顶屋），14 s 后散掉。
 * 假楼看着能躲，其实挡不住蜃珠光——接下来它更爱放珠光
 */
export const ShenCityPlan = {
  id: 'city', name: '海市', Count: 4, Seconds: 14, Rise: 1.2,
  spec: bossMove({ id: 'city', name: '海市', windup: 0.8, active: 1.2, recover: 0.4, cooldown: 16, recovery: 0.6, weight: 1.2, firstDelay: 6 }),
};

/**
 * 幻影（illusion，二阶段起）：蜃气一卷，场边多出两只（三阶段三只）一模一样的蚌，一起张壳吐泡——
 * 幻影没有影子、子弹从它身上穿过去；真的那只挨到一成血（10% 最大生命）的伤害或者 12 s 后幻影散掉
 */
export const ShenIllusionPlan = {
  id: 'illusion', name: '幻影', Seconds: 12, Break: 0.1,
  spec: bossMove({ id: 'illusion', name: '幻影', windup: 1.0, active: 0.8, recover: 0.6, cooldown: 20, recovery: 0.6, weight: 1.4, minPhase: 1, firstDelay: 2 }),
};

export const SHEN_PLANS = [ShenClapPlan, ShenBeamPlan, ShenBubblePlan, ShenCityPlan, ShenIllusionPlan];
