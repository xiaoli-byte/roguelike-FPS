import * as T from 'three';
import type { GameContext, IEnemy, ProjectileSpec } from '../../core/types';
import type { BlockableProjectileSpec } from '../../combat/Projectiles';
import { GroundDecal } from '../bosses/Visuals';
import { spawnGroundFlames } from '../fx/FlameFx';
import { zonePlayer } from '../Hazards';

const duration=2.35, radius=2.24;
const sight=new T.Vector3();

function pool(ctx:GameContext,at:T.Vector3,damage:number,source:IEnemy) {
  const y=ctx.world.groundHeight(at.x,at.z,at.y+.24);
  if(!Number.isFinite(y)||Math.abs(y-at.y)>1.85)return;
  const floor=new T.Vector3(at.x,y+.035,at.z), hearth=floor.clone();
  hearth.y+=.32;
  const zone=GroundDecal.acquire(ctx.stageGroup,0xff6518).circle(floor.x,floor.y,floor.z,radius);
  zone.pattern=1;
  spawnGroundFlames(ctx,floor,radius*.76,6,duration,.57);
  ctx.fx.ring(floor,radius,0xffae29,.37);
  let elapsed=0,next=.44;
  ctx.tasks.add(dt=>{
    elapsed+=dt;
    zone.time=elapsed;
    zone.opacity=Math.min(1,Math.max(0,(duration-elapsed)*2.8));
    if(elapsed>=duration){zone.release();return true;}
    if(elapsed>=next){
      next+=.52;
      const p=ctx.player;
      sight.copy(p.position);sight.y+=.55;
      if(p.invulnerableTime<=0&&!ctx.world.segmentBlocked(hearth,sight)){
        zonePlayer(ctx,floor,radius,damage*.22,'fire',source,.85);
      }
    }
    return false;
  });
}

/** 投罐瞄的是锁定时的地面。落点揭示和投射物共用飞行时钟，撞柱、挡下会收掉原来的警告。 */
export function castPot(ctx:GameContext,source:IEnemy,from:T.Vector3,target:T.Vector3,amount:number,decoy:boolean){
  const landing=target.clone();
  const y=ctx.world.groundHeight(landing.x,landing.z,landing.y+.37);
  if(Number.isFinite(y)&&Math.abs(y-landing.y)<3) landing.y=y;
  const flight=Math.min(1.64,1.02+from.distanceTo(landing)*.015);
  const velocity=landing.clone().sub(from).divideScalar(flight);
  const gravity=13.5;
  velocity.y+=.5*gravity*flight;
  const cancel=decoy?()=>{}:ctx.fx.groundWarning(landing,radius,flight,0xff842d);
  const spec:ProjectileSpec & BlockableProjectileSpec={
    owner:'enemy',sourceEnemy:source,position:from.clone(),velocity,gravity,radius:.193,
    lifetime:flight+.28,enemyDamage:decoy?0:amount,element:'fire',
    explosionRadius:decoy?0:radius,visual:'grenade',color:0xff7424,scale:1.38,
    onBlocked:cancel,
    onImpact:point=>{
      cancel();
      if(!decoy)pool(ctx,point,amount,source);
    },
  };
  ctx.projectiles.spawn(spec);
  ctx.fx.burst(from,0xffab3e,8,2.6,.35,.085,1);
  ctx.audio.play('enemy_shot',{position:from,volume:.58,pitch:.74});
}
