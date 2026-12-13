import type { HeroDef } from '../core/types';
import { installSchool } from './skills/schoolEffects';
import { FOX } from './skills/fox';
import { FALCON } from './skills/falcon';
import { BEAR } from './skills/bear';

import { drawThread, gather, liftLid, serveBun } from './skills/waystation';

function passive(hero:HeroDef,name:string,description:string):HeroDef['passive']{
  return {name,description,apply(ctx){
    const dispose=hero.passive.apply(ctx);
    const close=installSchool(ctx);
    return ()=>{close();dispose();};
  }};
}

// 存档、天赋、专属秘卷和初始属性继续使用原编号。燎使用完整的原版定义，鼯和磐保留新流派。
export const HEROES: HeroDef[] = [
  FOX,
  { ...FALCON, primary: drawThread, secondary: gather,
    passive: passive(FALCON,'踏云纱','可二段跳，按住跳跃滑翔。滞空时伤害提高 15%。') },
  { ...BEAR, primary: liftLid, secondary: serveBun,
    passive: passive(BEAR,'护灶','护盾提前 1 秒恢复。破盾时反震周围敌人，冷却 8 秒。') },
];
