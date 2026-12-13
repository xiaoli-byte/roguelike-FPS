import { learned } from './trades';
import { flare, installTrade } from './artistry';
import * as T from 'three';
import type { GameContext, IEnemy, DamageResult } from '../../core/types';
import { rank } from './illumination';
import { cancelDash, exposedTo, nearestEnemies, radiusScale, skillHit, stunEnemy } from './common';

const v=()=>new T.Vector3();
const amber=0xff974d, lilac=0xc267ff, vermilion=0xff3658;
const direct=(r:DamageResult)=>!r.immune && r.dealt>0 && (r.request.procDepth??0)===0
  && !r.request.tags?.includes('purge') && !['pet','scroll','status'].includes(r.request.source);

function arc(ctx:GameContext,start:T.Vector3,e:IEnemy,base:number){
  const dest=e.getBodyCenter(v());
  if(!e.alive||e.untargetable||ctx.world.segmentBlocked(start,dest))return;
  ctx.fx.lightning(start,dest,lilac);
  ctx.combat.damageEnemy(e,{...skillHit(base,'shock',1),point:dest,canCrit:false,procDepth:1,tags:['tingyu']});
}

interface Links { active:Set<IEnemy>; left:number; flash:number; }
const links=new WeakMap<GameContext,Links>();
export function tie(ctx:GameContext,targets:IEnemy[]){
  if(!rank(ctx,'secondary'))return;
  const active=new Set(targets.filter(t=>t.alive&&!t.untargetable));
  if(!active.size)return;
  links.set(ctx,{active,left:4,flash:0});
}
function conduct(ctx:GameContext){
  const off=ctx.events.on('enemy:damaged',({enemy:e,result:r})=>{
    const tier=rank(ctx,'secondary'), knot=links.get(ctx);
    if(!tier||!knot?.active.has(e)||!direct(r)||!ctx.player.alive)return;
    const pos=e.getBodyCenter(v());
    let left=tier===3?5:tier, count=0;
    const targets=[...knot.active].filter(t=>t!==e&&t.alive&&!t.untargetable)
      .sort((a,b)=>pos.distanceToSquared(a.position)-pos.distanceToSquared(b.position));
    for(const t of targets){
      if(!left)break;
      if(!exposedTo(ctx,t,pos))continue;
      arc(ctx,pos,t,.4*r.request.base);
      count++;left--;
    }
    if(tier===3&&!count&&e.alive)arc(ctx,pos.clone().add(new T.Vector3(0,2,0)),e,.4*r.request.base);
  });
  return ()=>{off();links.delete(ctx);};
}

const glides=new WeakMap<GameContext,{remaining:number}>();
function thunder(ctx:GameContext,n:number){
  const p=ctx.player;
  for(const e of nearestEnemies(ctx,p.eye,12,n===3?3:1,[],true)){
    if(e.untargetable)continue;
    const target=e.getBodyCenter(v());
    const top=target.clone();top.y+=3.4;
    const roof=ctx.world.raycast(target,new T.Vector3(0,1,0),3.4);
    if(roof)top.y=target.y+Math.max(.12,roof.distance-.1);
    arc(ctx,top,e,86);
    ctx.fx.ring(e.position,1.17,lilac,.24);
  }
}
function airCast(ctx:GameContext){
  return ctx.events.on('skill:used',()=>{
    const p=ctx.player,tier=rank(ctx,'passive');
    if(!tier||!p.alive||p.onGround)return;
    cancelDash(ctx);
    p.velocity.y=Math.max(p.velocity.y,6.7);
    ctx.fx.ring(p.position,2.18,vermilion,.32);
    thunder(ctx,tier);
    glides.set(ctx,{remaining:1.2});
  });
}
export function loomTick(ctx:GameContext,dt:number){
  const p=ctx.player, tier=rank(ctx,'passive');
  if(tier>=2&&p.alive&&!p.onGround){
    const air=glides.get(ctx)??{remaining:1.2};
    air.remaining-=dt;
    if(air.remaining<=0){air.remaining+=1.2;thunder(ctx,tier);}
    glides.set(ctx,air);
  }else glides.delete(ctx);
  const knot=links.get(ctx);
  if(!knot)return;
  knot.left-=dt;knot.flash-=dt;
  if(knot.left<=0||!p.alive){links.delete(ctx);return;}
  for(const e of knot.active)if(!e.alive||e.untargetable)knot.active.delete(e);
  if(knot.flash<=0){
    knot.flash=.17;
    let last:T.Vector3|undefined;
    for(const t of knot.active){
      const pos=t.getBodyCenter(v());
      ctx.fx.burst(pos,vermilion,2,.6,.21,.065,.25);
      if(last&&!ctx.world.segmentBlocked(last,pos))ctx.fx.beam(last,pos,vermilion,.023,.18);
      last=pos;
    }
  }
}
export function resetLoom(ctx:GameContext){links.delete(ctx);glides.delete(ctx);}

export function jumpSpark(ctx:GameContext,source:IEnemy){
  const pos=source.getBodyCenter(v());
  const next=nearestEnemies(ctx,pos,6,2,[],true).find(e=>e!==source&&!e.untargetable);
  if(next){arc(ctx,pos,next,48);if(next.alive)stunEnemy(ctx,next,.52);}
}

interface Kettle {
  boiling:number; pulse:number; heat:number; extra:number; next:number; food:number;
  fry:number; bank:number; ward:number; safety:number; rescue:number;
}
const pots=new WeakMap<GameContext,Kettle>();
const kettle=():Kettle=>({boiling:0,pulse:0,heat:0,extra:0,next:0,food:0,
  fry:0,bank:0,ward:2,safety:0,rescue:0});
function state(ctx:GameContext){
  let s=pots.get(ctx);
  if(!s){s=kettle();pots.set(ctx,s);}
  return s;
}
export function addHeat(ctx:GameContext,n=1) {
  const s=state(ctx);
  s.heat=Math.min(3,s.heat+n);
}
export function stoke(ctx:GameContext,hits:number,split:boolean){
  const d=state(ctx);
  if(rank(ctx,'primary')){d.boiling=4;d.pulse=.5;}
  const n=learned(ctx,'simmer')?Math.min(1,d.heat):d.heat;
  if(!split){d.extra+=n;d.next=.24;}
  d.heat-=n;
  const second=learned(ctx,'second');
  if(second&&n){
    ctx.player.reduceCooldowns(n*(second===2?2.5:1.6),'secondary');
    if(second===2&&n===3)ctx.player.addShield(15);
  }
  const borrow=learned(ctx,'borrow');
  if(borrow&&hits>=3-borrow)addHeat(ctx,borrow===2&&hits>=3?2:1);
  if(learned(ctx,'fry'))d.fry=4;
  return n;
}
export function fed(ctx:GameContext,first:boolean){
  const d=state(ctx);
  if(first){
    if(rank(ctx,'primary')===3){d.boiling=4;d.pulse=.5;}
    const t=learned(ctx,'counter');
    if(t)ctx.player.addShield(t===2?16:10);
    if(t===2)ctx.player.reduceCooldowns(2,'primary');
  }
  // A bite is one event even with both the innate bonus and 回锅劲.
  if(first||rank(ctx,'passive')>=2&&d.food<=0){
    d.food=.99;addHeat(ctx);
  }
}
export function resetKitchen(ctx:GameContext){pots.delete(ctx);}
function embers(ctx:GameContext){
  const a=ctx.events.on('player:damaged',e=>{
    if(e.amount>0&&ctx.player.alive){
      state(ctx).bank=0;
      if(rank(ctx,'passive'))addHeat(ctx);
    }
  });
  const b=ctx.events.on('player:shieldBroken',()=>{
    if(!ctx.player.alive)return;
    const d=state(ctx);
    if(rank(ctx,'passive')===3)d.heat=3;
    if(d.safety<=0&&d.heat&&learned(ctx,'simmer')){
      d.safety=8;
      ctx.player.addShield(d.heat*16);d.heat=0;
      ctx.fx.ring(ctx.player.position,2.7,amber,.4);
    }
    const t=learned(ctx,'rescue');
    if(t&&d.rescue<=0){
      d.rescue=8;ctx.player.reduceCooldowns(t===2?14:6,'secondary');
      if(t===2)ctx.player.heal(16);
    }
  });
  const c=ctx.events.on('player:dashed',()=>{
    const d=state(ctx),t=learned(ctx,'fry');
    if(!t||!ctx.player.alive||d.fry<=0)return;
    d.fry=-1;
  });
  return ()=>{a();b();c();resetKitchen(ctx);};
}
export function simmer(ctx:GameContext,dt:number){
  const p=ctx.player;
  if(!p.alive){resetKitchen(ctx);return;}
  const s=state(ctx);
  s.food-=dt;s.rescue-=dt;s.safety-=dt;
  if(s.fry>0)s.fry=Math.max(0,s.fry-dt);
  if(s.fry<0&&!p.isDashing){
    s.fry=0;
    const t=learned(ctx,'fry'),any=flare(ctx,p.position,4,t===2?165:110,'fry');
    if(t===2&&any.length)addHeat(ctx);
  }
  const bank=learned(ctx,'bank'),ward=learned(ctx,'warm');
  if(bank&&s.heat<bank){
    s.bank+=dt;
    if(s.bank+1e-6>=4-bank){s.bank=0;addHeat(ctx);}
  }else s.bank=0;
  if(s.heat&&ward){
    s.ward-=dt;
    if(s.ward<=1e-6){s.ward+=2;p.addShield(2*ward*s.heat);}
  }else s.ward=2;
  if(s.extra<=0&&s.boiling<=0)return;
  const pos=p.position.clone();pos.y+=.22;
  const pulse=(radius:number,damage:number,heavy:boolean)=>{
    const r=radius*radiusScale(ctx);
    ctx.fx.ring(pos,r,heavy?0xffd37e:amber,heavy?.34:.46);
    let any=false;
    for(const e of ctx.enemies.queryRadius(pos,r,[]).slice()){
      if(!e.alive||e.untargetable||!exposedTo(ctx,e,pos))continue;
      const center=e.getBodyCenter(v());
      const result=ctx.combat.damageEnemy(e,{...skillHit(damage,'fire',heavy?1:.36),procDepth:1,point:center,tags:['simmer']});
      if(!result?.immune&&(result?.dealt??0)>0)any=true;
      ctx.fx.burst(center,amber,5,1.5,.28,.09,0);
    }
    if(any&&!heavy&&rank(ctx,'primary')>=2)p.addShield(3);
  };
  if(s.extra>0){
    s.next-=dt;
    if(s.next<=1e-6){s.next+=.24;s.extra--;if(learned(ctx,'wok'))pulse(4.5,155,true);else pulse(8,68,true);}
  }
  if(s.boiling>0){
    s.pulse-=dt;s.boiling=Math.max(0,s.boiling-dt);
    if(s.pulse<=1e-6){s.pulse+=.5;pulse(3.45,32,false);}
  }
}

export function installSchool(ctx:GameContext){
  const hero=ctx.run.heroId;
  const clear=()=>{resetLoom(ctx);resetKitchen(ctx);};
  const off=[installTrade(ctx),ctx.events.on('stage:loaded',clear),ctx.events.on('run:ended',clear),ctx.events.on('player:died',clear)];
  if(hero==='falcon')off.push(conduct(ctx),airCast(ctx));
  if(hero==='bear')off.push(embers(ctx));
  return ()=>{off.forEach(fn=>fn());clear();};
}

/** Read-only status for the combat HUD. No state is installed by a UI read. */
export function schoolStatus(ctx:GameContext){
  if(ctx.run.heroId==='bear'){
    const k=pots.get(ctx);
    const heat=(rank(ctx,'passive')||k?.heat)?'火候 '+(k?.heat??0)+'/3':'';
    const soup=k?.boiling?'沸汤 '+Math.ceil(k.boiling)+'s':'';
    return [heat,soup].filter(Boolean).join('  ');
  }
  if(ctx.run.heroId==='falcon'){
    const knot=links.get(ctx);
    return knot?.active.size?'连心 '+knot.active.size+' · '+Math.ceil(knot.left)+'s':'';
  }
  return '';
}
