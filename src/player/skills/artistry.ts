import { Vector3 } from 'three';
import type { GameContext, IEnemy, DamageResult } from '../../core/types';
import { cancelDash, exposedTo, nearestEnemies, radiusScale, skillHit, stunEnemy } from './common';
import { learned } from './trades';

const gold=0xffbe53, red=0xff4565, lilac=0xcd9eff;
const v=()=>new Vector3();
const above=(q:Vector3,h=.7)=>q.clone().add(new Vector3(0,h,0));
function direct(r:DamageResult){
  return !r.immune&&r.dealt>0&&!(r.request.procDepth??0)&&!r.request.tags?.includes('purge')
    && (r.request.source==='weapon'||r.request.source==='skill'||r.request.source==='melee');
}
/** Secondary effects never create new knots or critical-hit loops. */
export function accent(ctx:GameContext,e:IEnemy,base:number,tag:string,shock=false){
  if(!e.alive||e.untargetable)return;
  const point=e.getBodyCenter(v());
  ctx.fx.burst(point,shock?lilac:gold,5,1.6,.21,.067);
  ctx.combat.damageEnemy(e,{...skillHit(base,shock?'shock':'fire',.4),procDepth:1,canCrit:false,point,tags:['craft',tag]});
}
export function around(ctx:GameContext,center:Vector3,radius:number){
  const pos=above(center);
  return ctx.enemies.queryRadius(pos,radius,[]).slice().filter(e=>e.alive&&!e.untargetable&&exposedTo(ctx,e,pos));
}
export function flare(ctx:GameContext,center:Vector3,r:number,damage:number,tag:string,shock=false) {
  const radius=r*radiusScale(ctx);
  ctx.fx.ring(above(center,.12),radius,shock?lilac:gold,.35);
  ctx.fx.burst(above(center,.46),shock?red:gold,12,3,.4,.14);
  const targets=around(ctx,center,radius);
  for(const e of targets)accent(ctx,e,damage,tag,shock);
  return targets;
}

interface WebState {
  spools:number;
  needle:number;
  airtime:number;
  boosted:boolean;
  liftAfterDash:boolean;
  spent:boolean;
  rebate:boolean;
  onLine?: (point:Vector3)=>boolean;
}
const silk=new WeakMap<GameContext,WebState>();
function weave(ctx:GameContext){
  let w=silk.get(ctx);
  if(!w)silk.set(ctx,w={spools:0,needle:0,airtime:0,boosted:false,liftAfterDash:false,spent:false,rebate:false});
  return w;
}
function wind(ctx:GameContext,n=1){
  const w=weave(ctx);
  if(w.spools<3)ctx.fx.ring(above(ctx.player.position,.24),.8,lilac,.23);
  w.spools=Math.min(w.spools+n,3);
}
export function threadCast(ctx:GameContext,onLine:(point:Vector3)=>boolean){
  weave(ctx).onLine=onLine;
  if(learned(ctx,'selvedge')===2)wind(ctx);
}
export function threadEnd(ctx:GameContext){
  const w=silk.get(ctx);if(w)w.onLine=undefined;
}
export function snag(ctx:GameContext,e:IEnemy,again:boolean){
  wind(ctx);
  if(again&&learned(ctx,'stitch')===2)accent(ctx,e,30,'stitch',true);
}
export function crossLine(ctx:GameContext){
  const t=learned(ctx,'cross');
  if(!t)return;
  wind(ctx,t);
  if(t===2)ctx.player.addShield(6);
}
export interface Thread { extend():void;life:{end():void} }
export function unwind(ctx:GameContext,center:Vector3,thread:Thread|undefined,targets:IEnemy[],hits:number){
  if(!hits)return;
  const w=weave(ctx),p=ctx.player;
  const shield=learned(ctx,'guard');
  if(shield)p.addShield(Math.min(3,Math.max(hits,shield))*(shield===2?7:4));
  const keep=learned(ctx,'keep'),n=keep?Math.min(1,w.spools):w.spools;
  w.spools-=n;
  let shots=n;
  if(keep&&n){thread?.extend();shots++;}
  if(thread&&learned(ctx,'cut')){
    thread.life.end();p.reduceCooldowns(5,'primary');shots+=3;
    ctx.fx.ring(center,5,red,.46);
    ctx.fx.burst(center,red,24,6,.55,.12);
  }
  const turn=learned(ctx,'returning');
  if(turn&&n){
    p.reduceCooldowns(n*(turn===2?1.5:.9),'primary');
    if(turn===2&&n>=2)p.addShield(8);
  }
  if(n>=2&&!p.onGround&&learned(ctx,'weave')&&!w.spent){
    w.spent=w.rebate=true;
    cancelDash(ctx);
    p.velocity.y=Math.max(p.velocity.y,7.4);
  }
  const focus=learned(ctx,'spindle');
  let last:IEnemy|undefined;
  // Distribute in order. If an earlier hit kills a target, retarget remaining shuttles.
  for(let i=0;i<shots;i++){
    const available=targets.filter(e=>e.alive&&!e.untargetable&&exposedTo(ctx,e,center));
    if(!available.length)break;
    const e=available[i%available.length];
    const orig=above(center,1.7+i*.23);
    orig.x+=Math.sin(i*2.4)*1.3;orig.z+=Math.cos(i*2.4)*1.3;
    const end=e.getBodyCenter(v());
    ctx.fx.lightning(ctx.world.segmentBlocked(orig,end)?center:orig,end,lilac);
    accent(ctx,e,64+(focus&&e===last?(focus===2?65:38):0),'shuttle',true);
    if(!i&&focus===2&&e.alive)stunEnemy(ctx,e,1);
    last=e;
  }
}
function landing(ctx:GameContext,w:WebState){
  const fall=learned(ctx,'fall');
  if(learned(ctx,'weave'))w.spools=0;
  if(fall&&w.airtime>=.65&&ctx.player.alive){
    const hit=flare(ctx,ctx.player.position,fall===2?6:4,fall===2?128:85,'fall',true);
    if(fall===2&&hit.some(e=>w.onLine?.(e.position)))wind(ctx);
  }
  w.liftAfterDash=w.boosted=w.spent=w.rebate=false;w.airtime=0;
}
export function tickSpools(ctx:GameContext,dt:number){
  if(!ctx.player.alive){silk.delete(ctx);return;}
  const w=weave(ctx);w.needle-=dt;
  const p=ctx.player;
  if(!p.onGround){
    w.airtime+=dt;
    // 冲刺期间移动控制器会逐帧清零纵向速度。等冲刺结束再托起，保留完整水平位移。
    if(w.liftAfterDash&&!p.isDashing){
      w.liftAfterDash=false;
      p.velocity.y=Math.max(p.velocity.y,6.3);
    }
  }else if(w.airtime>0||w.liftAfterDash)landing(ctx,w);
}
function tailor(ctx:GameContext){
  const off=[
    ctx.events.on('player:dashed',()=>{
      const t=learned(ctx,'ladder'),p=ctx.player,w=weave(ctx);
      if(!p.alive||p.onGround||!t||w.boosted)return;
      w.boosted=true;wind(ctx,t);
      if(t===2)w.liftAfterDash=true;
    }),
    ctx.events.on('enemy:damaged',({enemy:e,result:r})=>{
      const tier=learned(ctx,'needle');
      if(!tier||!ctx.player.alive||ctx.player.onGround||!r.isCrit||!direct(r))return;
      const w=weave(ctx);
      if(w.needle>0)return;
      w.needle=tier===1?1:.55;
      if(w.spools===3&&tier===2)accent(ctx,e,80,'needle',true);
      else wind(ctx);
    }),
    ctx.events.on('skill:used',({slot})=>{
      const w=silk.get(ctx);
      if(slot==='secondary'&&w?.rebate){
        w.rebate=false;
        ctx.player.reduceCooldowns(ctx.player.skills.secondary?.cooldownTotal??8,'secondary');
      }
    }),
  ];
  return ()=>off.forEach(fn=>fn());
}
export function artisanStatus(ctx:GameContext){
  const spools=silk.get(ctx)?.spools;
  return spools?'梭子 '+spools+'/3':'';
}
export function installTrade(ctx:GameContext){
  const off=ctx.run.heroId==='falcon'?tailor(ctx):null;
  const clear=()=>{silk.delete(ctx);};
  const reset=[ctx.events.on('stage:loaded',clear),ctx.events.on('player:died',clear),ctx.events.on('run:ended',clear)];
  return ()=>{off?.();reset.forEach(fn=>fn());clear();};
}
