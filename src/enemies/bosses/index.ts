/**
 * Boss 注册：旧三章 Boss（boss_colossus / boss_matriarch / boss_warlord）、第一章旱魃（boss_hanba）、第二章新首领鲲鹏（boss_kunpeng，
 * V2 关卡「北冥冰台」使用；LD-03 旧关卡仍由 bossIdForChapter 刷旧首领）
 * 第三章新首领火麒麟（boss_qilin，V2 关卡「祝融炉心」使用）与它在外墙上召出的吊鼎锁扣（boss_qilin_lock，非 Boss），
 * 以及妖后召唤的寒霜冰晶（boss_ice_crystal，非 Boss，仅由妖后召唤）。
 * 第四章 4-1 三领主（boss_kui / boss_feilian / boss_huashe）与飞廉的龙卷风柱见 lords/index.ts。
 */
import { registerEnemy } from '../Registry';
import { Colossus, COLOSSUS_DEF } from './Colossus';
import { Hanba, HANBA_DEF } from './Hanba';
import { CRYSTAL_DEF, IceCrystal } from './IceCrystal';
import { KunPeng, KUNPENG_DEF } from './KunPeng';
import { registerLords } from './lords';
import { Matriarch, MATRIARCH_DEF } from './Matriarch';
import { Qilin, QILIN_DEF } from './Qilin';
import { Shen, SHEN_DEF } from './shen/Shen';
import { Zhulong, ZHULONG_DEF } from './zhulong/Zhulong';
import { QILIN_LOCK_DEF, QilinLock } from './QilinLock';
import { Warlord, WARLORD_DEF } from './Warlord';

export function registerBosses(): void {
  registerEnemy(COLOSSUS_DEF, (ctx, opts) => new Colossus(ctx, opts));
  registerEnemy(HANBA_DEF, (ctx, opts) => new Hanba(ctx, opts));
  // 第一章关底三选一（world/desert/ch1Boss.ts）：蜃（海市主，干涸的月牙泉盐湖里的巨蚌）
  registerEnemy(SHEN_DEF, (ctx, opts) => new Shen(ctx, opts));
  // 烛龙（人面蛇身，盘在干涸的月牙泉湖心的石柱上；睁眼为昼、闭眼为夜）
  registerEnemy(ZHULONG_DEF, (ctx, opts) => new Zhulong(ctx, opts));
  registerEnemy(MATRIARCH_DEF, (ctx, opts) => new Matriarch(ctx, opts));
  registerEnemy(WARLORD_DEF, (ctx, opts) => new Warlord(ctx, opts));
  registerEnemy(CRYSTAL_DEF, (ctx, opts) => new IceCrystal(ctx, opts));
  registerEnemy(KUNPENG_DEF, (ctx, opts) => new KunPeng(ctx, opts));
  registerEnemy(QILIN_DEF, (ctx, opts) => new Qilin(ctx, opts));
  registerEnemy(QILIN_LOCK_DEF, (ctx, opts) => new QilinLock(ctx, opts));
  registerLords();
}

/** 第 chapter 章（0-based）的 Boss 敌人 id */
export function bossIdForChapter(chapter: number): string {
  return ['boss_colossus', 'boss_matriarch', 'boss_warlord'][Math.min(2, Math.max(0, chapter))];
}
