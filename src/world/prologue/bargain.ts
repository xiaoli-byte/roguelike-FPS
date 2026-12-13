import * as T from 'three';
import type { GameContext, Interactable, PalaceVisit, Rarity } from '../../core/types';
import type { Hall } from './palace';
import { brass, cedar, diamond, gild, iron, ivory, metal, patina, rod, sides, vermilion, wine } from './craft';
import { Stone, tau } from './stone';

const draws=[
  {name:'一纸签',emblem:'签',cost:25,source:'秘卷',lines:['抽取一份随机秘卷。','只会抽到本英雄还能学习的秘卷。']},
  {name:'封金签',emblem:'珍',cost:65,source:'精良秘卷',lines:['抽取一份精良或更高品质的秘卷。','没有合适的秘卷时保留灵石。']},
  {name:'灯匠遗匣',emblem:'匣',cost:95,source:'未知礼盒',lines:['一半机会得到稀有或更高品质秘卷。','三成开出 150 灵石。','另有两成只剩下 35 灵石。']},
];
function transfer(ctx:GameContext,delta:number){
  ctx.run.coins+=delta;
  ctx.events.emit('coins:changed',{coins:ctx.run.coins,delta});
}
export function bargain(ctx:GameContext,pledge:boolean):PalaceVisit{
  const flag=pledge?'palace.pledged':'palace.drawn';
  const run=ctx.run,location=run.stage,step=run.flags.prologueStep;
  const valid=()=>ctx.game.state==='modal'&&ctx.player.alive&&ctx.run===run&&
    !run.flags[flag]&&location===run.stage&&step===run.flags.prologueStep;
  const reward=(value:number)=>{
    transfer(ctx,value);ctx.ui.toast('获得 '+value+' 灵石','#ffda79',3.4);
    ctx.audio.play('buy');
  };
  if(pledge)return {
    kind:'pledge',caption:'碧魄　·　守闸人的秤',title:'以血易金',hint:'按当前生命支付，护盾不变。只能交易一次，至少保留 1 点生命。',
    options:()=>[55,125,210].map((value,i)=>{
      const percent=(i+1)*25,hp=ctx.player.hp;
      const cost=Math.max(1,Math.floor(hp*percent/100)),left=hp-cost;
      return {
        name:value+' 灵石',emblem:['薄','半','尽'][i],source:'付出当前生命的 '+percent+'%',color:['#fbc99d','#ffa376','#ff7860'][i],
        lines:['支付 '+cost+' 点生命','剩余生命  '+Math.max(0,Math.ceil(left))+' / '+ctx.player.maxHp(),'护盾仍为 '+Math.ceil(ctx.player.shield)],
        actions:[{label:'交付生命',disabled:left<1?'生命不足':undefined,commit:()=>{
          if(!valid()||hp!==ctx.player.hp||left<1)return '生命已变化，请重新确认';
          ctx.run.flags[flag]=1;ctx.player.hp=left;reward(value);
        }}],
      };
    }),
  };
  return {
    kind:'lot',caption:'余烬　·　十三枚灯签',title:'摇签问宝',hint:'清场后可抽一次。消耗本局灵石，离开不扣费。',
    options:()=>draws.map((d,i)=>({
      name:d.name,source:d.source,emblem:d.emblem,lines:d.lines,
      actions:[{label:'抽一次',price:d.cost,disabled:ctx.run.coins<d.cost?'灵石不足':undefined,commit:()=>{
        if(!valid()||ctx.run.coins<d.cost)return '无法交易，请检查灵石';
        const roll=i===2?ctx.rng.next():0;
        const gift=roll>=.8?35:roll>=.5?150:0;
        const scroll=gift?null:ctx.scrolls.roll(1,{minRarity:i as Rarity})[0];
        if(!scroll&&!gift)return '没有可领取的秘卷，未扣费';
        ctx.run.flags[flag]=1;
        transfer(ctx,-d.cost);
        if(scroll){
          ctx.scrolls.add(scroll.id);
          ctx.audio.play('skill_buff');
        }else reward(gift);
      }}],
    })),
  };
}

const sign='契印';
export function bargainArt(b:Stone){
  const h=b.room,spot=h.bargain;if(!spot)return;
  const pledge=h.setting==='archive',ink=pledge?0xff6146:0xffb339;
  b.at(spot.x,0,spot.z,0,()=>{
    b.vessel(0,0,0,[[0,.884],[.15,.833],[.203,.619],[.813,.538],[.919,.721]],iron,8);
    for(const y of [.111,.322,.782,.927])b.vessel(0,y,0,[[0,y===.322?.64:.789],[.043,y===.322?.64:.79]],brass,8);
    for(let i=0;i<8;i++)b.at(0,0,0,i*tau/8,()=>{
      diamond(b,0,.551,.56,.125,.203,gild);
      diamond(b,0,.551,.581,.066,.132,wine);
    });
    if(pledge){
      rod(b,[0,.873,0],[0,2.108,0],.075,brass);
      rod(b,[-.65,1.87,0],[.65,1.982,0],.047,gild);
      for(const s of sides){
        for(const d of sides)rod(b,[s*.47+d*.216,1.35+.044*s,0],[s*.49,1.92+.044*s,0],.014,brass);
        b.vessel(s*.47,1.232+.044*s,0,[[0,.055],[.093,.236],[.136,.23]],metal,10);
        b.vessel(s*.47,1.36+.044*s,0,[[0,.209],[.036,.222]],s>0?gild:vermilion,10,true);
        if(s>0)for(let i=0;i<5;i++)b.vessel(.48,1.448+i*.035,0,[[0,.113],[.03,.113]],gild,10);
      }
    }else{
      b.vessel(0,.96,0,[[0,.285],[.662,.389],[.674,.364]],wine,12);
      for(const h of [1.04,1.55])b.vessel(0,h,0,[[0,.392],[.063,.39]],brass,12);
      for(let j=0;j<13;j++){
        const a=j*tau/13,y=1.85+.231*b.random();
        rod(b,[0,1.271,0],[.342*Math.cos(a),y,.342*Math.sin(a)],.039,j===12?gild:cedar,.059,5);
        b.vessel(.342*Math.cos(a),y,.342*Math.sin(a),[[0,.059],[.092,.06]],j===12?ivory:vermilion,6);
      }
      b.write('签',0,1.309,.397,.352,ivory);
    }
    b.shade(0,0,1.672,1.723,.73);
    b.part(sign,()=>{
      diamond(b,0,2.657,0,.28,.391,ink,true);
      diamond(b,0,2.657,.02,.197,.302,patina);
      b.write(pledge?'契':'宝',0,2.675,.038,.271,ivory);
      b.air('halo',0,2.31,0,2.36,2.84,ink,.517);
      b.air('spark',0,1.64,0,.883,1.15,ink,.94,9);
    });
  });
}
export class Bargain {
  private mark:T.Object3D;
  readonly item:Interactable;
  private pledge:boolean;
  private off:()=>void;
  private flag:string;
  constructor(private ctx:GameContext,r:Hall,mesh:T.Mesh){
    this.pledge=r.setting==='archive';
    this.flag=this.pledge?'palace.pledged':'palace.drawn';
    this.mark=mesh.getObjectByName(sign)!;this.mark.visible=false;
    const pos=new T.Vector3(r.x+r.bargain!.x,1.52,r.z+r.bargain!.z);
    this.item={position:pos,enabled:false,radius:2.67,prompt:()=>this.pledge?
      {title:'以血易金',subtitle:'以当前生命换取灵石 · 可放弃',color:'#ff9878'}:
      {title:'摇签问宝',subtitle:'25 灵石起 · 秘卷或神秘礼盒',color:'#ffcc65'},
      onInteract:()=>{
        if(!this.item.enabled||ctx.player.position.distanceTo(pos)>3.3||ctx.run.flags[this.flag])return;
        ctx.ui.showPalace?.(bargain(ctx,this.pledge));
      }};
    this.off=ctx.interact.add(this.item);
  }
  update(active:boolean,t:number){
    this.item.enabled=this.mark.visible=active&&!this.ctx.run.flags[this.flag];
    if(this.item.enabled)this.mark.position.y=.081*Math.sin(2.66*t);
  }
  dispose(){this.off();}
}
