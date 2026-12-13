import type { GameContext, StageNode } from '../../core/types';
import type { OpeningPath } from './illumination';

/**
 * 手艺从局内行动解锁。存档只存编号、等级和轮次，查看、暂离或回到行囊不会重抽。
 * 同一行的手艺彼此独立，第四次领取时才选择本局唯一的绝活。
 */
export const workshop = {
  falcon: {
    name:'织染', resource:'梭子', meter:'敌人触线攒梭，最多 3 枚。收个结命中时放出所有梭子。',
    rule:'每梭追击结内一名敌人，造成 64 点雷伤。只有一名敌人时，梭子集中追击。',
    paths:['织阵','收针','踏云'],
    recipes:[
      ['拆阵齐发','裁云断锦','穿针','密针脚','先用自己的走位攒梭，趁敌人在线心时拆阵。'],
      ['一线长牵','长线绣','护心结','回线','留住梭子反复打结，借回线尽快再布一次阵。'],
      ['飞针踏雪','凌空换梭','飞针','云梯','在空中攒梭，趁满梭收结弹起，落地前再收一次。'],
    ],
    options:[
      ['cross','穿针','primary','自己跨进红线也能攒 1 梭，离线后可再次触发，间隔 1 秒。','每次改为 2 梭，另回盾 6。'],
      ['stitch','密针脚','primary','同一敌人再次触线的间隔从 1.3 降到 0.95 秒。','间隔降到 0.72 秒，重复触线额外造成 30 点雷伤。'],
      ['selvedge','锁边','primary','放线时在线心 4 米内施加一次牵引。','放线同时攒 1 梭，牵引半径扩大到 6 米。'],
      ['cut','裁云断锦','primary','红线尚在时收结命中会立刻拆阵，额外放出 3 梭，牵红线冷却缩短 5 秒。','拆阵后失去控场，需重新布线。',true],
      ['returning','回线','secondary','每消耗 1 梭，牵红线冷却缩短 0.9 秒。','每梭缩短 1.5 秒。消耗至少 2 梭再回盾 8。'],
      ['guard','护心结','secondary','收结每命中一人回盾 4，最多三人。','最多三人，每人回盾 7。只命中一人时按两人算。'],
      ['spindle','绕指柔','secondary','梭子连续命中同一目标时，从第二梭起每梭多造成 38 点雷伤。','额外雷伤提高到 65，首梭也使目标眩晕 1 秒。'],
      ['keep','长线绣','secondary','每次收结至多消耗 1 梭。有梭时额外放出 1 梭，并给当前红线续 2 秒。','单次布阵最多续 4 秒，无法一口气倾尽存梭。',true],
      ['needle','飞针','passive','空中直接暴击攒 1 梭，间隔 1 秒。','间隔缩短至 0.55 秒。满梭时改为追加 80 点雷伤。'],
      ['ladder','云梯','passive','空中冲刺攒 1 梭，每次起跳限一次。','改攒 2 梭，冲刺结束时将你向上托起。'],
      ['fall','落花针','passive','腾空至少 0.65 秒后落地，在脚下 4 米内落雷，造成 85 点伤害。','改为 6 米内造成 128 点伤害，命中红线附近的敌人另攒 1 梭。'],
      ['weave','凌空换梭','passive','空中消耗至少 2 梭收结，返还一次收个结并向上弹起。每次起跳限一次。','落地时清空剩余梭子。',true],
    ],
  },
  bear: {
    name:'掌勺', resource:'火候', meter:'每份食物第一次吃到时加 1 火候，上限 3。揭锅盖会用尽火候。',
    rule:'每层在身边追加一次 68 点火伤的震荡。满血也能吃到第一口，回锅劲另可受击攒火。',
    paths:['走灶','摆摊','掌火'],
    recipes:[
      ['追着火跑','滚油泼面','爆炒','借火','顶进敌群，冲刺带火。把攒出的火候全用在下一锅。'],
      ['一街飘香','分灶','添柴','坐店','在不同路口各摆一笼，走出补给圈也能隔空引爆。'],
      ['有备无患','文火慢炖','炉边暖','焖锅','先攒满火候，留两层护身。破盾时靠存火救急。'],
    ],
    options:[
      ['fry','爆炒','primary','揭盖后 4 秒内首次冲刺，在终点 4 米内造成 110 点火伤。','伤害提高到 165，命中时加 1 火候。'],
      ['scald','沸水浇头','primary','揭锅盖命中的敌人同时被点燃。','点燃时已在灼烧的敌人额外受到 96 点火伤。'],
      ['borrow','借火','primary','揭锅盖直接命中两名敌人时，为下一锅攒 1 火候。','命中一名即可。一次命中三名时攒 2 火候。'],
      ['wok','滚油泼面','primary','揭盖不再震退敌人。消耗火候的每次追震都改为贴身重击，造成 155 点火伤。','追震半径从 8 米缩小到 4.5 米。',true],
      ['kindling','添柴','secondary','食物落地时 4 米内若有敌人，立刻加 1 火候。','同时向附近的敌人喷出 98 点火伤。'],
      ['counter','坐店','secondary','首次吃到一份食物时回盾 10。','回盾提高到 16，并缩短揭锅盖冷却 2 秒。'],
      ['second','再来一笼','secondary','每次揭盖消耗火候时，每层缩短趁热吃冷却 1.6 秒。','每层缩短 2.5 秒。一次消耗三层时，再回盾 15。'],
      ['stove','分灶','secondary','有食物在场时揭盖，火候分给所有已落地的食物，每层各自释放一圈 102 点火伤。','有分灶时身边不再追震。单个热包子在喷完火后消失。',true],
      ['bank','焖锅','passive','连续 3 秒未受伤时自动攒 1 火候，上限为 1。','改为每 2 秒攒 1 火候，自动攒到 2 层。'],
      ['warm','炉边暖','passive','保有火候时，每 2 秒按层数回盾，每层 2。','提高至每层 4。'],
      ['rescue','救急汤','passive','破盾时趁热吃冷却缩短 6 秒，间隔 8 秒。','改为缩短 14 秒，并恢复 16 点生命。'],
      ['simmer','文火慢炖','passive','每次揭盖只消耗一层。破盾时耗尽余火，每层恢复 16 点护盾，间隔 8 秒。','需要为防守留火，无法一次打出多轮追震。',true],
    ],
  },
} as const;

type Owner = keyof typeof workshop;
export type Lesson = (typeof workshop)[Owner]['options'][number];
export type Trick = Lesson[0];
type Context = Pick<GameContext,'run'>;
export const trades = (hero:string) => Object.hasOwn(workshop,hero) ? workshop[hero as Owner] : undefined;
export function book(hero:string): readonly Lesson[]{return trades(hero)?.options??[];}
export function signature(lesson:Lesson){return lesson.length===6;}
export function limit(lesson:Lesson){return signature(lesson)?1:2;}
export const paths:OpeningPath[]=['primary','secondary','passive'];
const prefix='tingyu.trade.';
const earned=prefix+'earned',spent=prefix+'spent',swap=prefix+'swap',replaced=prefix+'replaced';
function flag(c:Context,key:string){return Math.max(0,Math.trunc(c.run?.flags?.[key]||0));}
export function learned(c:Context,id:Trick){return Math.min(2,flag(c,prefix+c.run?.heroId+'.'+id));}
export function round(c:Context){return flag(c,spent)+1;}
export function unspent(c:Context){return trades(c.run?.heroId)?Math.max(0,flag(c,earned)-flag(c,spent)):0;}
export function canSwap(c:Context){return unspent(c)>0&&flag(c,swap)<2&&round(c)!==4&&flag(c,replaced)!==round(c);}
export function swapsLeft(c:Context){return Math.max(0,2-flag(c,swap));}
export function award(c:Context,source:'first'|'lamp2'|'lamp4'|`site.${string}`){
  const id=prefix+'from.'+source;
  if(!trades(c.run.heroId)||flag(c,id)||flag(c,earned)>=19)return false;
  c.run.flags[id]=1;
  c.run.flags[earned]=flag(c,earned)+1;
  return true;
}
export function sitePrize(ctx:GameContext,stage:StageNode|null){
  if(!stage||stage.type!=='combat'||stage.chapter<0||stage.map==='0-1'||!ctx.player.alive)return;
  if(award(ctx,`site.${stage.map??(stage.chapter+1)+'-'+(stage.index+1)}`)){
    ctx.ui.toast('悟得新手艺　·　打开行囊可选一招','#ffde92',3.5);
  }
}
function mix(n:number) {
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return (n^(n>>>16))>>>0;
}
/** Each offer normally has one option from each category. Use a deterministic
 * offset for a refresh so no eligible alternative is silently repeated. */
export function offers(c:Context):Lesson[] {
  if(!unspent(c))return [];
  const pool=book(c.run.heroId).filter(q=>learned(c,q[0])<limit(q)&&signature(q)===(round(c)===4));
  if(round(c)===4)return pool;
  const page=flag(c,replaced)===round(c)?1:0;
  const seed=(c.run.seed>>>0)^Math.imul(round(c),0x9e3779b9);
  const list:Lesson[]=[];
  paths.forEach((p,i)=>{
    const own=pool.filter(q=>q[2]===p);
    if(own.length)list.push(own[(mix(seed+i)+page)%own.length]);
  });
  const rest=pool.filter(q=>!list.includes(q));
  while(list.length<3&&rest.length)list.push(rest.splice((mix(seed+11+list.length)+page)%rest.length,1)[0]);
  return list;
}
export function exchange(c:Context){
  if(!canSwap(c))return false;
  const before=offers(c);
  const last=flag(c,replaced);
  c.run.flags[replaced]=round(c);
  if(offers(c).every(a=>before.includes(a))){c.run.flags[replaced]=last;return false;}
  c.run.flags[swap]=flag(c,swap)+1;
  return true;
}
export function learn(c:Context,id:Trick,expectedRound:number) {
  if(expectedRound!==round(c)||!offers(c).some(q=>q[0]===id))return false;
  c.run.flags[prefix+c.run.heroId+'.'+id]=learned(c,id)+1;
  c.run.flags[spent]=expectedRound;
  return true;
}
