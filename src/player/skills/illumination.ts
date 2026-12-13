import { award, trades } from './trades';
import type { GameContext } from '../../core/types';

/** 每局从地宫带走的灯火。只保存等级，换英雄和重开都不改全局技能定义。 */
export type LightPath = 'primary'|'secondary'|'passive'|'echo';
export type LightRank = 0|1|2|3;
type RunContext = Pick<GameContext,'run'>;
type Line = { name:string; source:string; steps: [string,string,string] };
const paths = ['primary','secondary','passive','echo'] as const;
const echo:Line={name:'两灯相照',source:'主副联动',steps:['施技时另一技能冷却减 0.8 秒','冷却改为减 1.6 秒','在望乡亭放飞归灯，冷却减 2.4 秒']};
// A first rank changes the rule of play immediately. A player can specialise
// further or combine different first ranks as they reach the five altars.
export type OpeningPath = Exclude<LightPath,'echo'>;
const rows:Record<string,Record<LightPath,Line>>={
  fox:{
    primary:{name:'繁星引',source:'尾焰火灵',steps:['一轮火灵从 9 团增至 11 团','同一轮增至 13 团','同一轮增至 15 团']},
    secondary:{name:'漫山红',source:'燃爆雷',steps:['基础爆炸半径扩大至 5.1 米','半径 5.7 米，充能加快 1 秒','半径 6.3 米，充能上限加 1']},
    passive:{name:'薪火相传',source:'余烬',steps:['对灼烧目标的增伤升至 28%','增伤 36%，击杀灼烧目标回盾 3','增伤 44%，回盾增至 6']},echo,
  },
  falcon:{
    primary:{name:'经纬阵',source:'布阵 · 封路',steps:[
      '一次拉出纵横两条红线，共用触发间隔',
      '触线时电弧跳向另一名敌人并使其眩晕',
      '线阵持续 8 秒，每 2 秒把附近敌人拉向线心',
    ]},
    secondary:{name:'连心结',source:'聚敌 · 分摊',steps:[
      '结内敌人相连 4 秒，直接命中向另一人传导 40% 基础伤害',
      '伤害可同时传导给两名相连的敌人',
      '可传导给五名敌人，单个目标也受额外雷击',
    ]},
    passive:{name:'步云梭',source:'腾空 · 落雷',steps:[
      '在空中施放任一招，会向上弹起并落下一道雷',
      '滞空时每 1.2 秒引雷，落地后重新计时',
      '空中施技回盾 8，落雷可击中三名敌人',
    ]},echo,
  },
  bear:{
    primary:{name:'走火灶',source:'贴身 · 追击',steps:[
      '揭锅盖后随身带着沸汤，持续烫伤近敌 4 秒',
      '沸汤命中时为自己回盾，每半秒 3 点',
      '吃到每份食物的第一口也能重新煮沸 4 秒',
    ]},
    secondary:{name:'长明灶',source:'驻守 · 补给',steps:[
      '包子变成小蒸笼，留在 3 米内每秒回血 8，共 6 次',
      '满血时改回盾 10，多座蒸笼可同时生效',
      '揭锅盖时每座蒸笼也释放一轮蒸汽',
    ]},
    passive:{name:'回锅劲',source:'承伤 · 反击',steps:[
      '受击也能攒火候，最多三层',
      '蒸笼后续有效补给也攒一层火候，每秒限一次',
      '破盾立刻攒满，反震时回盾 12',
    ]},echo,
  },
};
const openings = ['primary','secondary','passive'] as const;
export function schools(hero:string){
  if(!trades(hero)||!Object.hasOwn(rows,hero))return [];
  return openings.map(path=>({path,...rows[hero][path]}));
}
export function opening(ctx:RunContext):OpeningPath{
  return openings.find((_,i)=>ctx.run?.flags?.['tingyu.open.'+ctx.run.heroId]===i+1)??'primary';
}
/** Only called when creating a NEW run. Never grant another rank on resume. */
export function beginSchool(ctx:RunContext,choice?:OpeningPath){
  const id=ctx.run.heroId;
  if(!trades(id)||!Object.hasOwn(rows,id)||ctx.run.flags['tingyu.open.'+id])return false;
  const i=choice?openings.indexOf(choice):0;
  if(i<0)return false;
  ctx.run.flags['tingyu.open.'+id]=i+1;
  ctx.run.flags[flag(ctx,openings[i])]=1;
  award(ctx,'first');
  return true;
}
function flag(ctx:RunContext,path:LightPath){return 'palace.light.'+ctx.run.heroId+'.'+path;}
export function rank(ctx:RunContext,path:LightPath):LightRank{
  const v=ctx.run?.flags?.[flag(ctx,path)];
  return v===1||v===2||v===3?v:0;
}
export function lights(ctx:RunContext){
  const hero=ctx.run?.heroId;
  if(!Object.hasOwn(rows,hero))return [];
  return paths.map(path=>({path,...rows[hero][path],level:rank(ctx,path)}));
}
export function lightChoices(ctx:RunContext){
  // 先把三条英雄专属路线摆在一起。一条走满才腾出灯位，解锁主副联动。
  return lights(ctx).filter(a=>a.level<(a.path==='echo'?2:3)).slice(0,3);
}
/** 燎从零阶开始，鼯和磐从所选的一阶流派开始。最后一阶由过门后的归灯点亮。 */
export function completeEcho(ctx:RunContext){
  if(!ctx.run.flags['palace.farewell']||rank(ctx,'echo')!==2)return false;
  ctx.run.flags[flag(ctx,'echo')]=3;
  return true;
}
export function claimed(ctx:RunContext,step:number){return !!ctx.run.flags['palace.bowl.'+step];}
export function kindle(ctx:RunContext,step:number,path:LightPath){
  if(!Number.isInteger(step)||step<1||step>5||step!==ctx.run.flags.prologueStep||claimed(ctx,step))return false;
  const choice=lightChoices(ctx).find(a=>a.path===path);
  if(!choice)return false;
  ctx.run.flags[flag(ctx,path)]=choice.level+1;
  ctx.run.flags['palace.bowl.'+step]=1;
  if(step===2||step===4)award(ctx,step===2?'lamp2':'lamp4');
  return true;
}
export function onLightCast(ctx:GameContext,slot:'primary'|'secondary'){
  const n=rank(ctx,'echo');
  if(n)ctx.player.reduceCooldowns(.8*n,slot==='primary'?'secondary':'primary');
  if(ctx.run?.heroId==='falcon'&&!ctx.player.onGround&&rank(ctx,'passive')===3)ctx.player.addShield(8);
}
