import type { GameContext,HeroDef } from '../../core/types';
import { rank, type OpeningPath } from '../../player/skills/illumination';
import { learned } from '../../player/skills/trades';

type Run=Pick<GameContext,'run'>;
export function skillsAtStart(h:HeroDef,path:OpeningPath){
  const ctx={run:{heroId:h.id,flags:{['palace.light.'+h.id+'.'+path]:1}}} as Run;
  return skillText(h,ctx);
}
/** Mirrors the active paths. Upgrade details remain available in the lamp and craft logs. */
export function skillText(h:HeroDef,c:Run){
  const q=rank(c,'primary'),e=rank(c,'secondary'),p=rank(c,'passive');
  if(h.id==='fox'){
    return [
      '召唤 '+(9+q*2)+' 团火灵，依次追踪敌人，每团造成 60 点火焰伤害。',
      '掷出燃爆雷，对 '+Number((4.5+e*.6).toFixed(1))+' 米内的敌人造成 120 点火焰伤害。',
      '对灼烧中的敌人增伤 '+(20+p*8)+'%。'+(p>=2?'击杀灼烧目标恢复 '+(p-1)*3+' 点护盾。':''),
    ];
  }
  if(h.id==='falcon'){
    const length=q?'十字线阵':'红线';
    return [
      '拉出'+length+'，持续 '+(q===3?8:6)+' 秒。敌人触线受 85 点雷伤、眩晕并攒 1 梭。',
      '牵引 '+(6+e*.5)+' 米内的敌人，造成 '+(135+e*20)+' 点雷伤。'+(e?'连心 4 秒，梭子追击。':'存梭会追击结内目标。'),
      '可二段跳和滑翔。滞空增伤 '+(15+8*p)+'%。'+(p?'空中施技弹起落雷。':''),
    ];
  }
  if(h.id==='bear'){
    const push=learned(c,'wok')?'震晕':'震晕并推开';
    return [
      push+'身边 '+Number((6+q*.6).toFixed(1))+' 米内的敌人，至多 210 点伤害。'+(q?'沸汤随身 4 秒。':'消耗火候追震。'),
      e?'放下蒸笼。3 米内每秒回血 8，持续 6 次。首口攒 1 火候。':'放下热包子，靠近吃掉回血 36 并加 1 火候。保留 12 秒。',
      '护盾提前 1 秒恢复。破盾反震至多 '+(p>=2?90:60)+' 点，冷却 '+(p?7-p:8)+' 秒。'+(p?'受击攒火候。':''),
    ];
  }
  return [h.primary.description,h.secondary.description,h.passive?.description??''];
}
