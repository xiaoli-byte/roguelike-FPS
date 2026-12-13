import * as T from 'three';
import type { GameContext, IEnemy } from '../../core/types';
import { bunGeometry } from '../../fx/steamedBun';
import { EffectSession, exposedTo, radiusScale, shockwave, skillHit, stunEnemy, type HeroSkillDef } from './common';
import { addHeat, fed, jumpSpark, loomTick, resetKitchen, resetLoom, simmer, stoke, tie } from './schoolEffects';
import { learned } from './trades';
import { crossLine, threadCast, threadEnd, snag, tickSpools, unwind, flare, around, accent } from './artistry';
import { rank } from './illumination';

const v=()=>new T.Vector3();
const gold=0xffcf61, silk=0xff4056, cream=0xffeac4;
const up=new T.Vector3(0,1,0);

/** Short-lived 3D props belong to the current game and stage. A retry, a
 * new room or run releases threads, food and their effects. */
function temporary(ctx:GameContext,name:string){
  const root=new T.Group(),life=new EffectSession();
  root.name=name;ctx.stageGroup.add(root);
  life.begin(ctx);
  life.track(()=>{
    root.removeFromParent();
    const materials=new Set<T.Material>(),geos=new Set<T.BufferGeometry>();
    root.traverse(o=>{
      if(o instanceof T.Mesh){
        geos.add(o.geometry);
        for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);
      }
    });
    for(const g of geos)g.dispose();
    for(const m of materials)m.dispose();
  });
  return {life,root};
}
function marker(parent:T.Object3D,point:T.Vector3,r:number,color:number){
  const mesh=new T.Mesh(new T.RingGeometry(r*.94,r,48),new T.MeshBasicMaterial({
    color,side:T.DoubleSide,transparent:true,opacity:.74,toneMapped:false,depthWrite:false,
  }));
  mesh.position.copy(point);mesh.position.y+=.044;
  mesh.rotation.x=-Math.PI/2;parent.add(mesh);
  return mesh;
}
function placeAhead(ctx:GameContext,range:number){
  const p=ctx.player,dir=p.getForward(v());
  const origin=p.position.clone().addScaledVector(up,.83);
  const hit=ctx.world.raycast(origin,dir,range+.28);
  const reach=hit?Math.max(0,hit.distance-.32):range;
  // Shorten the placement instead of placing a prop in a wall or over a void.
  for(let t=reach;t>=0;t-=.4){
    const q=p.position.clone().addScaledVector(dir,t);
    const y=ctx.world.groundHeight(q.x,q.z,q.y+.75,.14);
    if(!Number.isFinite(y)||Math.abs(y-q.y)>4.5)continue;
    q.y=y+.26;
    if(ctx.world.segmentBlocked(origin,q))continue;
    q.y=y;return q;
  }
  return null;
}

function drawToward(e:IEnemy,point:T.Vector3,goal:T.Vector3){
  const dir=goal.clone().sub(point);dir.y=0;
  const d=dir.length();
  if(d>.23){
    dir.setLength(Math.min(30,d*7.8));dir.y=1.44;
    e.knockback(dir);
  }
}

function stretchThread(ctx:GameContext,center:T.Vector3){
  const tier=rank(ctx,'primary'),half=5+tier*.5;
  const forward=ctx.player.getForward(v());
  const anchor=center.clone().addScaledVector(up,.57);
  const edges:T.Line3[]=[];
  for(const axis of tier?[forward.clone().cross(up),forward]:[forward.cross(up)]){
    const end=(sign:number)=>{
      const dir=axis.clone().multiplyScalar(sign);
      const block=ctx.world.raycast(anchor,dir,half+.13);
      return anchor.clone().addScaledVector(dir,block?Math.max(0,Math.min(half,block.distance-.12)):half);
    };
    const a=end(-1),b=end(1);
    if(a.distanceTo(b)>=1)edges.push(new T.Line3(a,b));
  }
  if(!edges.length)return null;
  const {root,life}=temporary(ctx,'鼯 · 牵红线');
  const sheen=new T.Color(0xffab63);
  const twine=new T.MeshBasicMaterial({color:silk,toneMapped:false});
  const cap=new T.MeshStandardMaterial({color:0xffbb60,roughness:.6});
  for(const edge of edges){
    const thread=new T.Mesh(new T.CylinderGeometry(.036,.036,edge.distance(),8),twine);
    thread.quaternion.setFromUnitVectors(up,edge.delta(v()).normalize());
    edge.getCenter(thread.position);root.add(thread);
    for(const q of [edge.start,edge.end]){
      const spindle=new T.Mesh(new T.CylinderGeometry(.115,.115,.69,14),twine);
      spindle.position.copy(q);root.add(spindle);
      for(const s of [-1,1]){
        const rim=new T.Mesh(new T.CylinderGeometry(.151,.151,.07,14),cap);
        rim.position.copy(q).y+=s*.345;root.add(rim);
      }
    }
  }
  const knot=new T.Mesh(new T.OctahedronGeometry(.177),cap);
  knot.position.copy(anchor);root.add(knot);
  const hit=new Map<IEnemy,number>();
  const pos=v(),nearest=v();
  const initial=tier===3?8:6,stitch=learned(ctx,'stitch');
  let t=0,next=1.6,span=initial,crossAgain=0,onThread=false;
  const byLine=(point:T.Vector3)=>{
    if(Math.abs(point.y-anchor.y)>1.45)return false;
    return edges.some(line=>{
      line.closestPointToPoint(point,true,nearest);
      return Math.hypot(nearest.x-point.x,nearest.z-point.z)<.84
        &&!ctx.world.segmentBlocked(nearest,point.clone().addScaledVector(up,.56));
    });
  };
  // The longitudinal thread often begins directly under the caster. Placing
  // one through your feet is not a crossing. Leave, then step back onto it.
  onThread=byLine(ctx.player.position);
  threadCast(ctx,byLine);life.track(()=>threadEnd(ctx));
  const lock=learned(ctx,'selvedge');
  if(lock){
    const r=lock===2?6:4;
    ctx.fx.ring(center,r,silk,.34);
    for(const e of around(ctx,center,r))drawToward(e,e.getBodyCenter(v()),anchor);
  }
  function update(dt:number){
    t+=dt;
    if(!ctx.player.alive||t>=span){life.end();return;}
    const entered=byLine(ctx.player.position);
    if(entered&&!onThread&&t>=crossAgain){crossLine(ctx);crossAgain=t+1;}
    onThread=entered;
    knot.rotation.y=t*3;
    knot.position.y=anchor.y+.055*Math.sin(t*4.1);
    twine.color.setHex(silk).lerp(sheen,.22+.2*Math.sin(t*7));
    const gather=tier===3&&t>=next;
    if(gather){
      ctx.fx.ring(center,half,silk,.4);
      next+=2;
    }
    for(const e of ctx.enemies.queryRadius(anchor,half+1.5,[]).slice()){
      if(!e.alive||e.untargetable)continue;
      e.getBodyCenter(pos);
      if(gather&&pos.distanceToSquared(anchor)<=half*half&&exposedTo(ctx,e,anchor)){
        drawToward(e,pos,anchor);
        ctx.fx.beam(pos,anchor,silk,.032,.2);
      }
      if(t<(hit.get(e)??0)||e.position.y>anchor.y+.68||e.position.y+e.height<anchor.y-.69)continue;
      for(const edge of edges){
        edge.closestPointToPoint(pos,true,nearest);
        if(Math.hypot(nearest.x-pos.x,nearest.z-pos.z)>1+e.radius||!exposedTo(ctx,e,nearest))continue;
        const again=hit.has(e);
        hit.set(e,t+(stitch===2?.72:stitch?.95:1.3));
        ctx.fx.beam(nearest,pos,silk,.048,.18);
        const result=ctx.combat.damageEnemy(e,{...skillHit(85,'shock',1),point:pos.clone()});
        if((result?.dealt??0)>0)snag(ctx,e,again);
        if(e.alive)stunEnemy(ctx,e,.8+.14*tier);
        if(tier>=2)jumpSpark(ctx,e);
        ctx.fx.burst(pos,silk,6,2.3,.32);
        break;
      }
    }
  }
  return {life,anchor,update,seconds:()=>span-t,extend(){span=Math.min(initial+4,span+2);}};
}
const threads=new WeakMap<GameContext,NonNullable<ReturnType<typeof stretchThread>>>();
export const drawThread:HeroSkillDef={
  id:'falcon_thread',name:'牵红线',cooldown:11,charges:1,
  description:'在前方拉起 10 米红线，持续 6 秒。经过的敌人眩晕 0.8 秒，受到 85 点雷电伤害。',
  activate(ctx){
    if(!ctx.player.alive)return false;
    const point=placeAhead(ctx,5);
    if(!point)return false;
    const line=stretchThread(ctx,point);
    if(!line)return false;
    threads.get(ctx)?.life.end();
    threads.set(ctx,line);line.life.track(()=>threads.delete(ctx));
    ctx.fx.beam(ctx.player.eye,line.anchor,silk,.04,.17);
    ctx.audio.play('skill_throw',{pitch:1.27});
    return true;
  },
  isActive:ctx=>threads.has(ctx),
  update(ctx,dt){threads.get(ctx)?.update(dt);loomTick(ctx,dt);tickSpools(ctx,dt);},
  reset(ctx){threads.get(ctx)?.life.end();resetLoom(ctx);},
};

export const gather:HeroSkillDef={
  id:'falcon_knot',name:'收个结',cooldown:8,charges:2,
  description:'将 6 米内的敌人拉向线心，造成 135 点雷电伤害。没有红线时在前方打结。',
  activate(ctx){
    if(!ctx.player.alive)return false;
    const target=threads.get(ctx)?.anchor??placeAhead(ctx,5)?.addScaledVector(up,.57);
    if(!target)return false;
    const tier=rank(ctx,'secondary');
    const r=(6+tier*.5)*radiusScale(ctx);
    const point=v(),linked:IEnemy[]=[];
    let hits=0;
    ctx.fx.ring(target,r,silk,.31);
    ctx.fx.burst(target,silk,33,6,.44,.1,1);
    for(const e of ctx.enemies.queryRadius(target,r,[]).slice()){
      if(!e.alive||e.untargetable||!exposedTo(ctx,e,target))continue;
      e.getBodyCenter(point);
      ctx.fx.beam(point,target,silk,.056,.27);
      const strike=ctx.combat.damageEnemy(e,{...skillHit(135+tier*20,'shock',1),point:point.clone(),knockback:0});
      if(!((strike?.dealt??0)>0))continue;
      hits++;
      if(!e.alive)continue;
      drawToward(e,point,target);
      linked.push(e);
      stunEnemy(ctx,e,.44);
    }
    unwind(ctx,target,threads.get(ctx),linked,hits);
    tie(ctx,linked);
    ctx.audio.play('skill_shock',{pitch:1.22,volume:.74});
    return true;
  },
};

export const liftLid:HeroSkillDef={
  id:'bear_steam',name:'揭锅盖',cooldown:9,charges:1,
  description:'蒸汽推开身边 6 米内的敌人，造成至多 210 点伤害，眩晕 1 秒。',
  activate(ctx){
    const p=ctx.player;
    if(!p.alive)return false;
    const tier=rank(ctx,'primary');
    const r=(6+.6*tier)*radiusScale(ctx);
    const pos=p.position.clone();
    const close=learned(ctx,'wok'),scald=learned(ctx,'scald');
    const touched=scald?around(ctx,pos,r):[], burning=new Set(touched.filter(e=>e.statuses.has('burn')));
    const hits=shockwave(ctx,pos,{radius:r,base:210,knockback:close?0:21,lift:close?0:5,stun:1+tier*.25,
      falloff:.58,color:cream,secondaryColor:gold,tags:['steam']});
    for(const e of touched)if(e.alive){
      ctx.combat.applyStatus(e,'burn',120,undefined,{depth:1});
      if(scald===2&&burning.has(e))accent(ctx,e,96,'scald');
    }
    const stoves=learned(ctx,'stove')?[...(meals.get(ctx)??[])].filter(i=>i.ready()):[];
    const heat=stoke(ctx,hits,stoves.length>0);
    if(heat)for(const meal of stoves)meal.boil(heat);
    for(const item of meals.get(ctx)??[]){
      if(item.tier===3&&item.ready())shockwave(ctx,item.point,{radius:4.2*radiusScale(ctx),base:148,knockback:10,
        lift:3,stun:.62,falloff:.72,color:cream,secondaryColor:gold,tags:['steam']});
    }
    for(let i=0;i<14;i++){
      const a=i*2.4;
      const q=pos.clone().add(new T.Vector3(1.56*Math.sin(a),.22,1.56*Math.cos(a)));
      ctx.fx.burst(q,cream,6,2.3,.66,.24,-2.1);
    }
    ctx.audio.play('skill_earth',{pitch:1.31});ctx.fx.shake(.22,.2);
    return true;
  },
  update:simmer,
  reset:resetKitchen,
};

function serve(ctx:GameContext,point:T.Vector3){
  const tier=rank(ctx,'secondary');
  const {root,life}=temporary(ctx,tier?'磐 · 小蒸笼':'磐 · 热包子');
  const parcel=new T.Group();root.add(parcel);
  const bun=new T.Mesh(bunGeometry(.35),new T.MeshStandardMaterial({
    color:cream,vertexColors:true,emissive:0xe59334,emissiveIntensity:.31,roughness:.98,
  }));
  parcel.add(bun);
  if(tier){
    const basket=new T.Mesh(new T.CylinderGeometry(.65,.61,.33,24),new T.MeshStandardMaterial({color:0xbc6428,roughness:.67}));
    basket.position.y=.18;parcel.add(basket);
    const trim=new T.MeshStandardMaterial({color:gold,roughness:.6});
    for(const h of [.03,.27,.34]){
      const ring=new T.Mesh(new T.TorusGeometry(.64,.027,6,24),trim);
      ring.rotation.x=Math.PI/2;ring.position.y=h;parcel.add(ring);
    }
    bun.scale.setScalar(.82);bun.position.set(0,.33,-.29);
    for(const x of [-.26,.26]){const b=bun.clone();b.position.set(x,.33,.16);parcel.add(b);}
  }
  const ring=marker(root,point,tier?3:.59,0x8beabd);
  const start=ctx.player.eye.clone().addScaledVector(up,-.25);
  const span=tier?6.39:12;
  let t=0,next=0,pulse=.36,count=0,fedOnce=false,lit=false,jets=0,jetTime=0;
  return {life,point,tier,ready:()=>t>=.36,boil(n:number){jets+=n;jetTime=0;},update(dt:number){
    t+=dt;
    const p=ctx.player;
    if(!p.alive||t>=span&&!jets){life.end();return;}
    const f=Math.min(1,t/.36);
    parcel.position.lerpVectors(start,point,f);
    parcel.position.y+=.35*Math.sin(f*Math.PI)+(tier?.02:.16+.049*Math.sin(t*3.6));
    parcel.rotation.y=t*.56;
    ring.material.opacity=(.65+.21*Math.sin(t*4))*(jets?1:Math.min(1,span-t));
    const top=parcel.position.clone().addScaledVector(up,tier?.57:.25);
    if(t>next){ctx.fx.burst(top,cream,2,.42,.56,.06,-1.6);next=t+.22;}
    if(f<1)return;
    if(!lit){
      lit=true;
      const level=learned(ctx,'kindling');
      if(level&&around(ctx,point,4).length){
        addHeat(ctx);
        if(level===2)flare(ctx,point,4,98,'kindling');
      }
    }
    if(jets){
      jetTime-=dt;
      if(jetTime<=0){
        jetTime+=.24;jets--;flare(ctx,point,5,102,'stove');
        if(!tier&&!jets){life.end();return;}
      }
      if(!tier||t>=span)return;
    }
    if(tier){
      if(t<pulse||count>=6)return;
      pulse+=1;count++;
      ctx.fx.ring(point,3,0x8beabd,.67);
      if(p.position.distanceToSquared(point)>9||ctx.world.segmentBlocked(p.eye,top))return;
      const gained=p.hp<p.maxHp()?p.heal(8):tier>=2?p.addShield(10):0;
      const first=!fedOnce;
      if(gained>0||first){
        fed(ctx,first);fedOnce=true;
        ctx.fx.beam(top,p.eye,0x8beabd,.023,.22);
      }
      return;
    }
    if(p.position.distanceToSquared(point)>1.48**2||ctx.world.segmentBlocked(p.eye,top))return;
    if(p.hp<p.maxHp())p.heal(36);
    fed(ctx,true);
    ctx.fx.burst(top,0x8beabd,17,2.2,.44,.11);
    ctx.audio.play('pickup_health');life.end();
  }};
}
const meals=new WeakMap<GameContext,Set<ReturnType<typeof serve>>>();
export const serveBun:HeroSkillDef={
  id:'bear_bun',name:'趁热吃',cooldown:14,charges:2,
  description:'放下一个热包子，靠近拾取后恢复 36 点生命。包子可保留 12 秒。',
  activate(ctx){
    if(!ctx.player.alive)return false;
    const point=placeAhead(ctx,1.86);
    if(!point)return false;
    const items=meals.get(ctx)??new Set<ReturnType<typeof serve>>();
    const bun=serve(ctx,point);
    items.add(bun);meals.set(ctx,items);
    bun.life.track(()=>{
      items.delete(bun);
      if(!items.size)meals.delete(ctx);
    });
    ctx.audio.play('skill_buff',{pitch:.93});
    return true;
  },
  update(ctx,dt){meals.get(ctx)?.forEach(item=>item.update(dt));},
  reset(ctx){meals.get(ctx)?.forEach(item=>item.life.end());},
};


export function fieldStatus(ctx:GameContext){
  const web=threads.get(ctx);
  if(web)return '线阵 '+Math.ceil(web.seconds())+'s';
  const count=meals.get(ctx)?.size;
  if(count)return (rank(ctx,'secondary')?'蒸笼':'热包子')+' × '+count;
  return '';
}
